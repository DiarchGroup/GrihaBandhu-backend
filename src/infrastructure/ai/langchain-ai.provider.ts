import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChatOpenAI } from '@langchain/openai';
import * as z from 'zod';
import type {
  AiProvider,
  DrawingType,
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
import type { Facing } from './floor-plan-prompt';

const MAX_FLOORS = 5;

// Text-only call, so generous. It overlaps the image work rather than adding to
// it, and writePlanNarrative falls back to a written summary when it expires.
const NARRATIVE_TIMEOUT_MS = 30_000;

const FLOOR_LABELS = [
  'Ground floor',
  'First floor',
  'Second floor',
  'Third floor',
  'Roof / terrace',
];

// Structured plan returned alongside the generated drawings. Rooms come from
// the allocator (source of truth); the model only fills narrative fields.
// Coerced, not strict: the model returns vastuScore as a bare number ("8")
// often enough that a strict z.string() threw and dropped the ENTIRE narrative —
// summary, cost and next step included — to the hardcoded fallback over one
// field's JSON type. Every field here is display text, so accepting a number and
// stringifying it loses nothing.
const PlanSchema = z.object({
  summary: z.coerce
    .string()
    .describe('2-3 sentence description of the home concept'),
  extraInfo: z.coerce
    .string()
    .describe('Vastu/feature notes worth calling out'),
  estimatedCost: z.coerce
    .string()
    .describe('Rough construction cost range in INR'),
  vastuScore: z.coerce
    .string()
    .describe('Vastu compliance rating, e.g. "8/10"'),
  nextStep: z.coerce.string().describe('One-line suggested next action'),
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

  // Bounded on purpose: this runs inside generatePlan's request budget alongside
  // the image renders, and the SDK's default is unlimited time with 2 retries —
  // a stalled narrative could outlast the caller for a field the plan has a
  // perfectly good fallback for.
  private model(): ChatOpenAI {
    return new ChatOpenAI({
      apiKey: this.config.getOrThrow<string>('openai.apiKey'),
      model: this.config.getOrThrow<string>('openai.chatModel'),
      temperature: 0.3,
      timeout: NARRATIVE_TIMEOUT_MS,
      maxRetries: 1,
    });
  }

  // Produces the WRITTEN plan only — rooms per floor, narrative, and the list of
  // floors it covers. It renders no images.
  //
  // Drawing them here is what kept blowing the caller's request window: one
  // render measures ~50s, and rendering several concurrently to fit the window
  // provoked transient upstream failures (a bodyless 520, or a socket closing
  // mid-body) on roughly one call in four, so a floor would silently go missing.
  // Sequential single-image requests through generateDrawing avoid both problems:
  // each one is short, and isolated calls do not collide. The client walks
  // `floors` and asks for them one at a time.
  //
  // Room placement is still decided here, once, for the whole house — which is
  // what stops the gym appearing on every storey and what lets a drawing
  // requested minutes later match the plan it belongs to.
  async generatePlan(
    preferences: PlannerPreferences,
  ): Promise<PlannerGenerateResult> {
    const { spec, floors, houseLabels } = this.resolveSpec(preferences);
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
      floors: houseLabels,
      floorPlans: [],
    };
  }

  async generateDrawing(
    preferences: PlannerPreferences,
    floorLabel: string,
    drawingType: DrawingType,
    baseImageBase64: string | null,
  ): Promise<string> {
    const { spec, floors, houseLabels } = this.resolveSpec(preferences);
    const floor = floors.find((f) => f.label === floorLabel);
    if (!floor) {
      throw new Error(`Unknown floor "${floorLabel}" for these preferences`);
    }

    // generateAligned decides for itself whether the base is usable: it edits
    // from the reference for true overlays and falls back to a text render for
    // floor-plan, elevation, or a failed edit.
    return this.imageService.generateAligned(
      { ...requestFor(spec, floor, houseLabels), drawingType },
      baseImageBase64,
    );
  }

  // The single place preferences become concrete rooms. Both the initial plan
  // and every later on-demand drawing go through it, which is what keeps an
  // overlay aligned with a floor plan rendered minutes earlier.
  private resolveSpec(preferences: PlannerPreferences): {
    spec: NormalizedSpec;
    floors: AllocatedFloor[];
    houseLabels: string[];
  } {
    const spec = normalize(preferences);
    const floors = allocateRoomsToFloors({
      bedrooms: spec.bedrooms,
      bathrooms: spec.bathrooms,
      kitchenStyle: spec.kitchenStyle,
      floors: spec.floors,
      specials: preferences.specials,
      features: preferences.features,
    });
    return { spec, floors, houseLabels: floors.map((f) => f.label) };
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

// The per-floor half of a FloorPlanRequest, minus drawingType. Shared so the
// initial floor plan and a later overlay describe the same floor identically.
function requestFor(
  spec: NormalizedSpec,
  floor: AllocatedFloor,
  houseLabels: string[],
) {
  return {
    plotWidth: spec.plotWidth,
    plotDepth: spec.plotDepth,
    unit: spec.unit,
    facing: spec.facing,
    floorLabel: floor.label,
    bedrooms: spec.bedrooms,
    bathrooms: spec.bathrooms,
    kitchenStyle: spec.kitchenStyle,
    rooms: floor.rooms,
    layoutLock: layoutLockFor(floor, houseLabels),
    notes: floor.notes,
  };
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
  if (/master bedroom/.test(n)) return '14x16 ft';
  if (/bedroom/.test(n)) return '12x14 ft';
  if (/living/.test(n)) return '16x18 ft';
  if (/dining/.test(n)) return '12x12 ft';
  if (/kitchen/.test(n)) return '10x12 ft';
  if (/pool/.test(n)) return '12x24 ft';
  if (/sauna|steam|jacuzzi/.test(n)) return '6x8 ft';
  if (/closet|laundry|utility|mud/.test(n)) return '6x8 ft';
  if (/garage/.test(n)) return '12x20 ft';
  if (/courtyard|deck|balcony/.test(n)) return 'open';
  if (/theatre|theater|games/.test(n)) return '14x18 ft';
  if (/gym/.test(n)) return '12x14 ft';
  if (/pooja|puja/.test(n)) return '8x8 ft';
  if (/office|study/.test(n)) return '10x12 ft';
  if (/bath|powder/.test(n)) return '6x8 ft';
  if (/store|servant/.test(n)) return '8x10 ft';
  if (/parking/.test(n)) return '12x18 ft';
  if (/terrace|garden/.test(n)) return 'open';
  return '10x12 ft';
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
