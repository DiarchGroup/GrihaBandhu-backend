import type { DrawingType } from './ai-provider.interface';

// Migrated from GrihaBandhu-agents/floor-plan-feature/backend/prompt-template.ts
// and extended to be floor-aware, drawing-type-aware, and layout-locked so
// overlays (electrical/plumbing/vastu) match the same floor plan.

export type Unit = 'ft' | 'm';
export type Facing = 'north' | 'south' | 'east' | 'west';

export interface FloorPlanRequest {
  plotWidth: number;
  plotDepth: number;
  unit: Unit;
  facing: Facing;
  // Human-readable floor label, e.g. "Ground floor", "First floor".
  floorLabel: string;
  drawingType: DrawingType;
  bedrooms: number;
  bathrooms: number;
  kitchenStyle: 'open' | 'separate';
  // Rooms allocated to THIS floor only — never the whole-house list.
  rooms: string[];
  // Size per room, parallel to `rooms` (e.g. "12x14 ft" or "open"). When given,
  // the drawing must label rooms with exactly these instead of inventing sizes.
  roomSizes?: string[];
  // Stable layout lock (same string for every drawing type on this floor).
  layoutLock?: string;
  notes?: string;
  // When true, the model is editing a reference floor-plan image; walls must
  // stay fixed and only the drawing-type overlay may change.
  fromReference?: boolean;
}

export const NOTES_MAX_LENGTH = 300;

// Drawing types that should be derived from a floor-plan reference so walls
// and room layout stay consistent.
export const OVERLAY_DRAWING_TYPES: readonly DrawingType[] = [
  'electrical',
  'plumbing',
  'vastu',
] as const;

export function isOverlayDrawingType(type: DrawingType): boolean {
  return (OVERLAY_DRAWING_TYPES as readonly string[]).includes(type);
}

// The style block is what makes the output read as an architect's line drawing
// rather than a render. It differs slightly per drawing type.
const STYLE_BY_TYPE: Record<DrawingType, string> = {
  'floor-plan': `- Furniture drawn as simple black line-art icons only (beds with a pillow rectangle, sofas with cushion divisions, dining tables with chairs, kitchen counters with a sink circle and stove square, toilets and basins as standard symbols).
- Every room labeled with its name and its dimensions exactly as given in the room list — never invent, round or change a dimension.`,
  electrical: `- Overlay standard electrical symbols: light points (circle with cross), switches, power sockets, distribution board, ceiling fan points and wiring runs as thin lines.
- Label each room; include a small legend of the electrical symbols used.
- Keep furniture as light grey linework only so wiring stays readable.`,
  plumbing: `- Overlay water supply lines (solid) and drainage lines (dashed) with standard plumbing fixtures: WC, wash basin, shower, kitchen sink, and a main line to the street.
- Label each wet area; include a small legend of the plumbing symbols used.`,
  vastu: `- Overlay a Vastu Purusha grid dividing the plot into a 3x3 (or 9x9) mandala with the eight directions and Brahmasthan (centre) marked.
- Annotate which activities belong in which zone (kitchen SE, master bedroom SW, pooja NE, etc.).`,
  elevation: `- Draw a front elevation (not a top-down plan): the façade as seen from the entry side, showing floor lines, windows, doors, parapet and overall height dimensions.`,
};

const HEADING_BY_TYPE: Record<DrawingType, string> = {
  'floor-plan':
    'a clean 2D architectural floor plan drawing, viewed strictly top-down (orthographic projection, no perspective, no isometric angle)',
  electrical:
    'a clean 2D electrical layout drawing over a top-down floor plan (orthographic projection)',
  plumbing:
    'a clean 2D plumbing and drainage layout over a top-down floor plan (orthographic projection)',
  vastu:
    'a clean 2D Vastu Shastra directional grid over a top-down floor plan (orthographic projection)',
  elevation:
    'a clean 2D architectural front elevation drawing (orthographic projection, straight-on view, no perspective)',
};

export function buildPrompt(input: FloorPlanRequest): string {
  const {
    plotWidth,
    plotDepth,
    unit,
    facing,
    floorLabel,
    drawingType,
    bedrooms,
    bathrooms,
    kitchenStyle,
    rooms,
    roomSizes,
    layoutLock,
    notes,
    fromReference,
  } = input;

  const roomList = rooms.map((room, i) =>
    roomSizes?.[i] ? `${room} (${roomSizes[i]})` : room,
  );
  const roomsLine = rooms.length
    ? `Rooms to place on this floor ONLY (width x depth): ${roomList.join(', ')}.`
    : 'No dedicated rooms on this floor — open plan / circulation only.';
  const notesLine = notes
    ? `Additional preferences for this floor: ${notes.slice(0, NOTES_MAX_LENGTH)}`
    : '';
  const lockLine = layoutLock?.trim()
    ? `LAYOUT LOCK (must match across all drawing types for this floor): ${layoutLock.trim()}`
    : '';

  const consistencyBlock = fromReference
    ? `
REFERENCE IMAGE RULES — enforce strictly:
- A reference floor plan image is provided. Treat it as the single source of truth for walls, doors, windows, room shapes and labels.
- Keep the EXACT same exterior walls, interior partition walls, door swings, window positions and room names as the reference.
- Do NOT redesign, mirror, rotate, or re-partition the plan.
- Only add or change what this drawing type requires (${titleFor(drawingType)} overlay / annotations).
- Room dimensions and overall plot outline must match the reference.
`
    : drawingType !== 'elevation'
      ? `
CONSISTENCY RULES — enforce strictly:
- This floor's wall layout must be unique to the rooms listed for this floor.
- Do NOT copy special rooms (gym, home theatre, pooja, etc.) onto floors that do not list them.
- Place each listed room exactly once on this floor.
`
      : '';

  const prompt = `
${capitalize(HEADING_BY_TYPE[drawingType])}. This is the ${floorLabel}.

STYLE — enforce strictly:
- Black line-work on a white background.
- Exterior walls drawn as thick black lines with a diagonal hatch pattern between them (poché).
- Interior walls drawn as thin black lines.
- Doors shown as an opening in the wall with a thin quarter-circle arc indicating the swing direction.
- Windows shown as a break in the wall with a thin double parallel line.
${STYLE_BY_TYPE[drawingType]}
- A small north-arrow compass rose in one corner.
- A dimension line along the top and left showing overall plot dimensions.
- A title block along the bottom reading exactly: "Conceptual ${titleFor(drawingType)} — ${floorLabel} — For visualization only".
- The overall look should read as a professional architect's black-ink drawing on white paper.
${consistencyBlock}
LAYOUT REQUIREMENTS:
- Plot size: ${plotWidth} ${unit} wide by ${plotDepth} ${unit} deep.
- Entry facing: ${facing}.
- Draw to scale: the exterior outline has exactly the plot's width-to-depth proportion and fills the canvas; each room's drawn size is proportional to its stated dimensions relative to the plot.
- The overall dimension lines read exactly ${plotWidth} ${unit} (top) and ${plotDepth} ${unit} (left). Show no other dimension figures besides the room labels.
- Floor being drawn: ${floorLabel}.
- Whole house has ${bedrooms} bedroom(s) and ${bathrooms} bathroom(s) across all floors — this drawing is ONLY the ${floorLabel}.
- Kitchen style for the house: ${kitchenStyle === 'open' ? 'open kitchen connected to the dining/living area' : 'separate enclosed kitchen'} (include kitchen only if listed in this floor's rooms).
- ${roomsLine}
- ${lockLine}
- ${notesLine}

DO NOT include:
- No photorealistic rendering. No watercolor. No 3D perspective or isometric view${drawingType === 'elevation' ? ' (a straight-on elevation is fine)' : ''}.
- No color fills, no gradients, no shadows, no textures other than the wall hatch.
- No people, no cars, no exterior landscaping or trees.
- No mirrored, upside-down, or rotated text.
- No rooms that are not listed for this floor (especially gym, home theatre, pooja, guest room unless listed above).
`.trim();

  // Drop empty bullets rather than sending the model a bare "- ".
  return prompt
    .split('\n')
    .filter((line) => line.trim() !== '-')
    .join('\n');
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function titleFor(type: DrawingType): string {
  switch (type) {
    case 'floor-plan':
      return 'Floor Plan';
    case 'electrical':
      return 'Electrical Layout';
    case 'plumbing':
      return 'Plumbing Layout';
    case 'vastu':
      return 'Vastu Plan';
    case 'elevation':
      return 'Elevation';
  }
}
