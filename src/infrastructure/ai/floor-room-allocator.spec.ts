import {
  allocateRoomsToFloors,
  layoutLockFor,
} from './floor-room-allocator';

describe('allocateRoomsToFloors', () => {
  it('puts gym and home theatre on exactly one floor each (not every floor)', () => {
    const floors = allocateRoomsToFloors({
      bedrooms: 3,
      bathrooms: 2,
      kitchenStyle: 'open',
      floors: [
        { label: 'Ground floor', rooms: [] },
        { label: 'First floor', rooms: [] },
      ],
      specials: ['gym', 'home theatre'],
      features: [],
    });

    const ground = floors.find((f) => f.label === 'Ground floor')!;
    const first = floors.find((f) => f.label === 'First floor')!;

    const gymFloors = floors.filter((f) =>
      f.rooms.some((r) => /gym/i.test(r)),
    );
    const theatreFloors = floors.filter((f) =>
      f.rooms.some((r) => /theatre|theater/i.test(r)),
    );

    expect(gymFloors).toHaveLength(1);
    expect(theatreFloors).toHaveLength(1);
    // Entertainment / gym prefer the upper floor on multi-storey homes.
    expect(first.rooms.some((r) => /gym/i.test(r))).toBe(true);
    expect(first.rooms.some((r) => /theatre|theater/i.test(r))).toBe(true);
    expect(ground.rooms.some((r) => /gym/i.test(r))).toBe(false);
    expect(ground.rooms.some((r) => /living/i.test(r))).toBe(true);
  });

  it('does not put the same bedroom on every floor', () => {
    const floors = allocateRoomsToFloors({
      bedrooms: 3,
      bathrooms: 2,
      kitchenStyle: 'separate',
      floors: [
        { label: 'Ground floor', rooms: [] },
        { label: 'First floor', rooms: [] },
      ],
      specials: [],
      features: [],
    });

    const masterOn = floors.filter((f) =>
      f.rooms.some((r) => /master bedroom/i.test(r)),
    );
    expect(masterOn).toHaveLength(1);

    const allRooms = floors.flatMap((f) => f.rooms.map((r) => r.toLowerCase()));
    const bedroomMentions = allRooms.filter((r) => r.includes('bedroom'));
    // 3 bedrooms → 3 names, not 6.
    expect(bedroomMentions.length).toBe(3);
  });

  it('respects explicit floorSpecs room lists', () => {
    const floors = allocateRoomsToFloors({
      bedrooms: 2,
      bathrooms: 1,
      kitchenStyle: 'open',
      floors: [
        { label: 'Ground floor', rooms: ['Living', 'Kitchen'] },
        { label: 'First floor', rooms: ['Master bedroom', 'Gym'] },
      ],
      specials: ['home theatre'],
      features: [],
    });

    expect(floors[0]!.rooms).toEqual(
      expect.arrayContaining(['Living', 'Kitchen']),
    );
    expect(floors[1]!.rooms).toEqual(
      expect.arrayContaining(['Master bedroom', 'Gym']),
    );
    // Missing special placed once.
    const theatreFloors = floors.filter((f) =>
      f.rooms.some((r) => /theatre|theater/i.test(r)),
    );
    expect(theatreFloors).toHaveLength(1);
  });

  it('layoutLock names only this floor rooms and bans other floors', () => {
    const floors = allocateRoomsToFloors({
      bedrooms: 2,
      bathrooms: 1,
      kitchenStyle: 'open',
      floors: [
        { label: 'Ground floor', rooms: [] },
        { label: 'First floor', rooms: [] },
      ],
      specials: ['gym'],
      features: [],
    });
    const first = floors[1]!;
    const lock = layoutLockFor(
      first,
      floors.map((f) => f.label),
    );
    expect(lock).toMatch(/THIS floor only/i);
    expect(lock).toMatch(/Ground floor/);
    expect(lock).toMatch(/Gym/i);
  });
});
