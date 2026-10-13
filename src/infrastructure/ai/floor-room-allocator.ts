// Deterministic room-to-floor assignment. Specials and bedrooms must land on
// exactly one floor — the image model used to get "Include: gym, home theatre"
// as global notes and put them on every drawing.

export interface FloorSeed {
  label: string;
  // When non-empty (explicit floorSpecs from the client), these win and we
  // only fill gaps for bedrooms/wet areas if nothing was listed.
  rooms: string[];
  notes?: string;
}

export interface AllocatedFloor {
  label: string;
  rooms: string[];
  // Floor-local notes only (never the whole house's specials list).
  notes?: string;
}

export interface AllocateInput {
  bedrooms: number;
  bathrooms: number;
  kitchenStyle: 'open' | 'separate';
  floors: FloorSeed[];
  specials: string[];
  features: string[];
}

const OVERLAY_FEATURES = new Set([
  'modular wardrobes',
  'false ceiling',
  'solar water heating',
  'rainwater harvesting',
  'lift',
  'covered parking',
]);

// Preferred floor for each special (index into floors; -1 = top floor).
function specialFloorIndex(special: string, floorCount: number): number {
  const s = special.toLowerCase();
  if (floorCount <= 1) return 0;

  if (/pool|swimming|terrace|roof|deck|sky lounge/.test(s))
    return floorCount - 1;
  if (
    /pooja|puja|servant|store|parking|garage|guest|courtyard|laundry|utility|cellar|mud/.test(
      s,
    )
  ) {
    return 0;
  }
  if (
    /theatre|theater|gym|office|study|library|sauna|steam|jacuzzi|spa|bar|games|music|play|yoga|meditation|balcony|closet|lounge/.test(
      s,
    )
  ) {
    // Entertainment / workout / work: first upper floor when multi-storey.
    return Math.min(1, floorCount - 1);
  }
  // Default: ground for unknowns.
  return 0;
}

function bedroomName(i: number, total: number): string {
  if (i === 0) return 'Master bedroom';
  if (total === 2) return 'Bedroom 2';
  return `Bedroom ${i + 1}`;
}

function isRoofLabel(label: string): boolean {
  return /roof|terrace/i.test(label);
}

/**
 * Assigns every bedroom and special to exactly one floor. Does not invent
 * specials the customer did not ask for.
 */
export function allocateRoomsToFloors(input: AllocateInput): AllocatedFloor[] {
  const floorCount = Math.max(1, input.floors.length);
  const floors: AllocatedFloor[] = input.floors.map((f) => ({
    label: f.label,
    rooms: [...f.rooms],
    notes: f.notes,
  }));

  const anyExplicit = floors.some((f) => f.rooms.length > 0);
  if (anyExplicit) {
    // Client/agent already assigned rooms. Still ensure specials that appear
    // only in the global list get a single home if missing from every floor.
    placeMissingSpecials(floors, input.specials);
    return floors.map(dedupeRooms);
  }

  // --- Auto allocation ---------------------------------------------------
  const n = floorCount;
  const bedroomNames = Array.from({ length: input.bedrooms }, (_, i) =>
    bedroomName(i, input.bedrooms),
  );

  // Ground floor core always present (unless the only floor is a roof label).
  const ground = floors[0];
  if (!isRoofLabel(ground.label)) {
    ground.rooms.push(
      'Living room',
      'Dining',
      input.kitchenStyle === 'open' ? 'Open kitchen' : 'Kitchen',
    );
  }

  // Spread bedrooms: single floor → all on ground; multi → master upstairs
  // when possible, extras balanced, never every bedroom on every floor.
  if (n === 1) {
    ground.rooms.push(...bedroomNames);
  } else {
    // Prefer master on first upper floor; remaining bedrooms fill upper floors
    // first, then ground if we run out of upper slots.
    const upper = floors.slice(1).filter((f) => !isRoofLabel(f.label));
    const targets = upper.length ? upper : floors.slice(1);
    bedroomNames.forEach((name, i) => {
      if (targets.length === 0) {
        ground.rooms.push(name);
        return;
      }
      const dest = targets[i % targets.length];
      dest.rooms.push(name);
    });
  }

  // Bathrooms: one common on ground + one attached-ish per 2 bedrooms upstairs.
  if (!isRoofLabel(ground.label)) {
    ground.rooms.push('Powder room');
  }
  const bathCount = Math.max(0, input.bathrooms - 1);
  for (let i = 0; i < bathCount; i++) {
    const dest = floors[Math.min(i + 1, n - 1)] ?? ground;
    if (!dest.rooms.some((r) => /bath/i.test(r))) {
      dest.rooms.push(i === 0 ? 'Master bathroom' : `Bathroom ${i + 1}`);
    }
  }

  placeMissingSpecials(floors, input.specials);

  // Features that are rooms/spaces (not finishes) go on a single floor.
  for (const feature of input.features) {
    const f = feature.toLowerCase();
    if (OVERLAY_FEATURES.has(f) && !/parking|garden|terrace|lift/.test(f)) {
      continue; // finishes — mentioned in house notes, not as rooms
    }
    if (/terrace garden|terrace/.test(f)) {
      const roof = floors.find((x) => isRoofLabel(x.label)) ?? floors[n - 1];
      pushUnique(roof.rooms, 'Terrace garden');
    } else if (/covered parking|parking/.test(f)) {
      pushUnique(ground.rooms, 'Covered parking');
    } else if (/lift/.test(f)) {
      // Lift shaft implied on every floor — skip as a named room.
    }
  }

  return floors.map(dedupeRooms);
}

function placeMissingSpecials(
  floors: AllocatedFloor[],
  specials: string[],
): void {
  const n = floors.length;
  for (const special of specials) {
    const name = special.trim();
    if (!name) continue;
    const already = floors.some((f) =>
      f.rooms.some((r) => r.toLowerCase() === name.toLowerCase()),
    );
    if (already) continue;
    const idx = specialFloorIndex(name, n);
    pushUnique(floors[idx].rooms, capitalizeWords(name));
  }
}

function pushUnique(rooms: string[], room: string): void {
  if (!rooms.some((r) => r.toLowerCase() === room.toLowerCase())) {
    rooms.push(room);
  }
}

function dedupeRooms(floor: AllocatedFloor): AllocatedFloor {
  const seen = new Set<string>();
  const rooms: string[] = [];
  for (const r of floor.rooms) {
    const key = r.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    rooms.push(r);
  }
  return { ...floor, rooms };
}

function capitalizeWords(s: string): string {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Compact layout lock string shared by every drawing of a floor. */
export function layoutLockFor(
  floor: AllocatedFloor,
  houseFloors: string[],
): string {
  const others = houseFloors.filter((l) => l !== floor.label);
  const onlyHere = floor.rooms.length
    ? `Rooms on THIS floor only: ${floor.rooms.join(', ')}.`
    : 'No dedicated rooms listed — keep this floor as circulation / open space.';
  const notElsewhere = others.length
    ? ` Do NOT draw rooms that belong on other floors (${others.join(', ')}). Those spaces exist elsewhere in the house.`
    : '';
  return onlyHere + notElsewhere;
}

// Typical [width, depth] in feet before fitting to the plot; null = open space.
function defaultDims(name: string): [number, number] | null {
  const n = name.toLowerCase();
  if (/master bedroom/.test(n)) return [14, 16];
  if (/bedroom/.test(n)) return [12, 14];
  if (/living/.test(n)) return [16, 18];
  if (/dining/.test(n)) return [12, 12];
  if (/kitchen/.test(n)) return [10, 12];
  if (/pool/.test(n)) return [12, 24];
  if (/sauna|steam|jacuzzi/.test(n)) return [6, 8];
  if (/closet|laundry|utility|mud/.test(n)) return [6, 8];
  if (/garage/.test(n)) return [12, 20];
  if (/courtyard|deck|balcony/.test(n)) return null;
  if (/theatre|theater|games/.test(n)) return [14, 18];
  if (/gym/.test(n)) return [12, 14];
  if (/pooja|puja/.test(n)) return [8, 8];
  if (/office|study/.test(n)) return [10, 12];
  if (/bath|powder/.test(n)) return [6, 8];
  if (/store|servant/.test(n)) return [8, 10];
  if (/parking/.test(n)) return [12, 18];
  if (/terrace|garden/.test(n)) return null;
  return [10, 12];
}

// Share of the plot the rooms may occupy; the rest is walls, circulation and
// stairs. Calibration knob — tune against real drawings.
const USABLE_FRACTION = 0.75;
// Big plot, few rooms: grow rooms, but not into absurd 30 ft bedrooms.
const MAX_UPSCALE = 1.4;
const MIN_ROOM_SIDE_FT = 4;

/**
 * Sizes for one floor's rooms (parallel to `rooms`), scaled so they fit the
 * plot. Deterministic: the written plan and every drawing get the same numbers.
 */
// ponytail: uniform area scaling, not a layout solver — rooms are guaranteed to
// fit by area, not to tile. Real coordinates need a solver + SVG renderer.
export function sizeRooms(
  rooms: string[],
  plotWidth: number,
  plotDepth: number,
): string[] {
  const dims = rooms.map(defaultDims);
  const total = dims.reduce((sum, d) => sum + (d ? d[0] * d[1] : 0), 0);
  const budget = plotWidth * plotDepth * USABLE_FRACTION;
  const scale = total ? Math.min(Math.sqrt(budget / total), MAX_UPSCALE) : 1;
  const fit = (side: number, max: number) =>
    Math.max(MIN_ROOM_SIDE_FT, Math.min(Math.round(side * scale), max));
  return dims.map((d) =>
    d ? `${fit(d[0], plotWidth)}x${fit(d[1], plotDepth)} ft` : 'open',
  );
}
