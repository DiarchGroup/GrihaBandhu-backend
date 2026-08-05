import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChatOpenAI } from '@langchain/openai';
import * as z from 'zod';
import type {
  AiProvider,
  DrawingType,
  FloorPlanImage,
  PlannerChatHistoryEntry,
  PlannerGenerateResult,
  PlannerPreferences,
} from './ai-provider.interface';
import { FloorPlanImageService } from './floor-plan-image.service';
import {
  allocateRoomsToFloors,
  layoutLockFor,
  type AllocatedFloor,
} from './floor-room-allocator';
import {
  isOverlayDrawingType,
  type Facing,
} from './floor-plan-prompt';

// Bound cost/latency: at most this many drawings per generate() call.
const MAX_IMAGES = 12;
const MAX_FLOORS = 5;

const FLOOR_LABELS = [
  'Ground floor',
  'First floor',
  'Second floor',
  'Third floor',
  'Roof / terrace',
];

// Structured plan returned alongside the generated drawings. Rooms come from
// the allocator (source of truth); the model only fills narrative fields.
const PlanSchema = z.object({
  summary: z.string().describe('2-3 sentence description of the home concept'),
  extraInfo: z.string().describe('Vastu/feature notes worth calling out'),
  estimatedCost: z.string().describe('Rough construction cost range in INR'),
  vastuScore: z.string().describe('Vastu compliance rating, e.g. "8/10"'),
  nextStep: z.string().describe('One-line suggested next action'),
});

// Real AiProvider backed by OpenAI chat + image models. Room placement is
// deterministic in code so gym/home theatre never appear on every floor; image
// overlays are edited from a base floor plan so electrical matches the walls.
@Injectable()
export class LangchainAiProvider implements AiProvider {
  private readonly logger = new Logger(LangchainAiProvider.name);

  constructor(
    private readonly config: ConfigService,
    private readonly imageService: FloorPlanImageService,
  ) {}

  private model(): ChatOpenAI {
    return new ChatOpenAI({
      apiKey: this.config.getOrThrow<string>('openai.apiKey'),
      model: this.config.getOrThrow<string>('openai.chatModel'),
      temperature: 0.3,
    });
  }

  async generatePlan(
    preferences: PlannerPreferences,
  ): Promise<PlannerGenerateResult> {
    const spec = normalize(preferences);
    const floors = allocateRoomsToFloors({
      bedrooms: spec.bedrooms,
      bathrooms: spec.bathrooms,
      kitchenStyle: spec.kitchenStyle,
      floors: spec.floors,
      specials: preferences.specials,
      features: preferences.features,
    });

    const houseLabels = floors.map((f) => f.label);
    const requested = orderedDrawingTypes(spec.drawingTypes);
    const needBaseReference = requested.some(isOverlayDrawingType);

    const collected: FloorPlanImage[] = [];

    for (const floor of floors) {
      if (collected.length >= MAX_IMAGES) break;

      const layoutLock = layoutLockFor(floor, houseLabels);
      const baseRequest = {
        plotWidth: spec.plotWidth,
        plotDepth: spec.plotDepth,
        unit: spec.unit,
        facing: spec.facing,
        floorLabel: floor.label,
        bedrooms: spec.bedrooms,
        bathrooms: spec.bathrooms,
        kitchenStyle: spec.kitchenStyle,
        rooms: floor.rooms,
        layoutLock,
        notes: floor.notes,
      };

      // Floor plan first (even if only as a hidden reference for overlays).
      let baseB64: string | null = null;
      const wantsFloorPlan = requested.includes('floor-plan');
      if (wantsFloorPlan || needBaseReference) {
        try {
          baseB64 = await this.imageService.generate({
            ...baseRequest,
            drawingType: 'floor-plan',
          });
          if (wantsFloorPlan) {
            collected.push({
              floor: floor.label,
              drawingType: 'floor-plan',
              imageBase64: baseB64,
            });
          }
        } catch (err) {
          this.logger.error(
            `floor-plan failed for ${floor.label}: ${String(err)}`,
          );
        }
      }

      for (const drawingType of requested) {
        if (drawingType === 'floor-plan') continue;
        if (collected.length >= MAX_IMAGES) break;

        try {
          const imageBase64 = await this.imageService.generateAligned(
            { ...baseRequest, drawingType },
            // Elevation is façade-only; overlays use the base plan.
            drawingType === 'elevation' ? null : baseB64,
          );
          collected.push({
            floor: floor.label,
            drawingType,
            imageBase64,
          });
        } catch (err) {
          this.logger.error(
            `${drawingType} failed for ${floor.label}: ${String(err)}`,
          );
        }
      }
    }

    const structured = await this.writePlanNarrative(preferences, floors, spec);

    return {
      ...structured,
      rooms: floors.flatMap((floor) =>
        floor.rooms.map((name) => ({
          name,
          size: estimateRoomSize(name),
          floor: floor.label,
        })),
      ),
      floorPlans: collected,
    };
  }

  private async writePlanNarrative(
    preferences: PlannerPreferences,
    floors: AllocatedFloor[],
    spec: NormalizedSpec,
  ): Promise<z.infer<typeof PlanSchema>> {
    const floorLines = floors
      .map(
        (f) =>
          `- ${f.label}: ${f.rooms.length ? f.rooms.join(', ') : '(open / circulation)'}`,
      )
      .join('\n');

    const prompt =
      `You are GrihaBandhu, an Indian residential architect. Write a short plan ` +
      `narrative for a ${preferences.bhk} home on a ${spec.plotWidth}x${spec.plotDepth} ${spec.unit} plot, ` +
      `${spec.facing}-facing, ${spec.kitchenStyle} kitchen.\n` +
      `Room allocation is FIXED (do not move rooms between floors):\n${floorLines}\n` +
      `Features: ${preferences.features.join(', ') || 'none'}. ` +
      `Vastu preference: ${preferences.vastu}. Budget: ${preferences.budget ?? 'unspecified'}.\n` +
      `Return ONLY JSON matching: { summary, extraInfo, estimatedCost, vastuScore, nextStep }.`;

    try {
      const reply = await this.model().invoke([
        {
          role: 'system',
          content:
            'You output strict JSON only, no markdown. Costs in INR ranges. ' +
            'Respect the fixed room allocation exactly.',
        },
        { role: 'user', content: prompt },
      ]);
      const text =
        typeof reply.content === 'string'
          ? reply.content
          : JSON.stringify(reply.content);
      const json = extractJson(text);
      return PlanSchema.parse(json);
    } catch (err) {
      this.logger.error(`plan narrative failed: ${String(err)}`);
      return {
        summary: `A ${preferences.bhk} concept across ${floors.length} floor(s) on a ${spec.plotWidth}×${spec.plotDepth} ${spec.unit} plot.`,
        extraInfo: preferences.specials.length
          ? `Special rooms placed once: ${preferences.specials.join(', ')}.`
          : '',
        estimatedCost: preferences.budget
          ? `Around ${preferences.budget} (indicative)`
          : 'Estimate pending architect review',
        vastuScore:
          preferences.vastu === 'strict'
            ? '9/10'
            : preferences.vastu === 'not required'
              ? 'N/A'
              : '8/10',
        nextStep: 'Review drawings with an architect before civil work.',
      };
    }
  }

  async chat(
    message: string,
    history: PlannerChatHistoryEntry[],
  ): Promise<string> {
    const messages = [
      {
        role: 'system' as const,
        content:
          'You are the GrihaBandhu construction planning assistant. Give ' +
          'concise, practical advice on home design, materials, Vastu and ' +
          'budgeting in the Indian context. Keep replies under 120 words.',
      },
      ...history.map((h) => ({
        role: h.sender === 'user' ? ('user' as const) : ('assistant' as const),
        content: h.message,
      })),
      { role: 'user' as const, content: message },
    ];
    const reply = await this.model().invoke(messages);
    return typeof reply.content === 'string'
      ? reply.content
      : JSON.stringify(reply.content);
  }
}

interface NormalizedFloor {
  label: string;
  rooms: string[];
  notes?: string;
}

interface NormalizedSpec {
  plotWidth: number;
  plotDepth: number;
  unit: 'ft' | 'm';
  facing: Facing;
  bedrooms: number;
  bathrooms: number;
  kitchenStyle: 'open' | 'separate';
  floors: NormalizedFloor[];
  drawingTypes: DrawingType[];
}

// floor-plan first so overlays can share it; elevation last.
function orderedDrawingTypes(types: DrawingType[]): DrawingType[] {
  const order: DrawingType[] = [
    'floor-plan',
    'electrical',
    'plumbing',
    'vastu',
    'elevation',
  ];
  const set = new Set(types);
  return order.filter((t) => set.has(t));
}

// The planner form is fuzzy free-text ("3 BHK", "north-facing", "30x40" or a
// sqft number). Map it to the concrete inputs the image prompt needs.
function normalize(p: PlannerPreferences): NormalizedSpec {
  const bedrooms = clamp(parseInt(p.bhk, 10) || 2, 1, 6);
  const { plotWidth, plotDepth } = parsePlot(p.plotSize);
  return {
    plotWidth,
    plotDepth,
    unit: 'ft',
    facing: parseFacing(p.vastu),
    bedrooms,
    bathrooms: clamp(Math.ceil(bedrooms / 2), 1, 5),
    kitchenStyle: /open/i.test(p.kitchen) ? 'open' : 'separate',
    floors: resolveFloors(p),
    drawingTypes:
      p.drawingTypes && p.drawingTypes.length ? p.drawingTypes : ['floor-plan'],
    // Deliberately no global "Include: specials" notes — specials are assigned
    // per floor by allocateRoomsToFloors so they do not leak onto every drawing.
  };
}

// Explicit per-floor assignments win. Otherwise fall back to N auto-allocated
// floors from the generic labels (rooms filled by allocateRoomsToFloors).
function resolveFloors(p: PlannerPreferences): NormalizedFloor[] {
  if (p.floorSpecs && p.floorSpecs.length) {
    return p.floorSpecs
      .slice(0, MAX_FLOORS)
      .map((s) => ({ label: s.floor, rooms: s.rooms ?? [], notes: s.notes }));
  }
  return FLOOR_LABELS.slice(0, clamp(p.floors ?? 1, 1, MAX_FLOORS)).map(
    (label) => ({ label, rooms: [] }),
  );
}

export function parsePlot(plotSize?: string): {
  plotWidth: number;
  plotDepth: number;
} {
  const wxd = plotSize?.match(/(\d+)\s*[x×]\s*(\d+)/i);
  if (wxd) {
    return {
      plotWidth: clamp(Number(wxd[1]), 15, 100),
      plotDepth: clamp(Number(wxd[2]), 15, 100),
    };
  }
  // A single number is treated as area in sqft → nearest ~3:4 rectangle.
  const area = Number(plotSize);
  if (Number.isFinite(area) && area > 0) {
    const w = clamp(Math.round(Math.sqrt(area * 0.75)), 15, 100);
    const d = clamp(Math.round(area / w), 15, 100);
    return { plotWidth: w, plotDepth: d };
  }
  return { plotWidth: 30, plotDepth: 40 };
}

function parseFacing(vastu: string): Facing {
  const m = vastu.toLowerCase().match(/north|south|east|west/);
  return (m?.[0] as Facing) ?? 'east';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function estimateRoomSize(name: string): string {
  const n = name.toLowerCase();
  if (/master bedroom/.test(n)) return "14x16 ft";
  if (/bedroom/.test(n)) return "12x14 ft";
  if (/living/.test(n)) return "16x18 ft";
  if (/dining/.test(n)) return "12x12 ft";
  if (/kitchen/.test(n)) return "10x12 ft";
  if (/theatre|theater/.test(n)) return "14x18 ft";
  if (/gym/.test(n)) return "12x14 ft";
  if (/pooja|puja/.test(n)) return "8x8 ft";
  if (/office|study/.test(n)) return "10x12 ft";
  if (/bath|powder/.test(n)) return "6x8 ft";
  if (/store|servant/.test(n)) return "8x10 ft";
  if (/parking/.test(n)) return "12x18 ft";
  if (/terrace|garden/.test(n)) return "open";
  return "10x12 ft";
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced?.[1]?.trim() ?? text.trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return JSON.parse(raw.slice(start, end + 1));
  }
  return JSON.parse(raw);
}
