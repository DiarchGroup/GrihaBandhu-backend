import type { PlannerGenerateResult } from '../../infrastructure/ai/ai-provider.interface';
import {
  buildImageUrl,
  safeParseJson,
  toPersistablePlan,
  toPlannerPlan,
  type PlannerImageRow,
} from './planner-plan.mapper';

const row = (over: Partial<PlannerImageRow> = {}): PlannerImageRow => ({
  id: 'plimg_1',
  floor: 'Ground floor',
  drawing_type: 'floor-plan',
  content_type: 'image/png',
  bytes: 1024,
  ...over,
});

describe('buildImageUrl', () => {
  it('points at the authenticated image route under the global prefix', () => {
    expect(buildImageUrl('proj_1', 'plimg_9')).toBe(
      '/api/v1/projects/proj_1/ai-planner/images/plimg_9',
    );
  });

  it('encodes both segments so a crafted id cannot escape the path', () => {
    expect(buildImageUrl('proj/../secret', 'plimg/../x')).toBe(
      '/api/v1/projects/proj%2F..%2Fsecret/ai-planner/images/plimg%2F..%2Fx',
    );
  });
});

describe('safeParseJson', () => {
  it('parses valid json', () => {
    expect(safeParseJson('{"a":1}')).toEqual({ a: 1 });
  });

  it('returns null instead of throwing on malformed json', () => {
    expect(safeParseJson('not json')).toBeNull();
    expect(safeParseJson('')).toBeNull();
  });
});

describe('toPersistablePlan', () => {
  it('drops floorPlans so no pixels reach result_json', () => {
    const result = {
      summary: 's',
      rooms: [{ name: 'Living', size: '18x14', floor: 'Ground floor' }],
      extraInfo: 'e',
      estimatedCost: '80 lakh',
      vastuScore: '8/10',
      nextStep: 'n',
      floors: ['Ground floor'],
      floorPlans: [
        {
          floor: 'Ground floor',
          drawingType: 'floor-plan' as const,
          imageBase64: 'AAAA',
        },
      ],
    } satisfies PlannerGenerateResult;

    const persistable = toPersistablePlan(result);

    expect(persistable).not.toHaveProperty('floorPlans');
    expect(JSON.stringify(persistable)).not.toContain('AAAA');
    expect(persistable.summary).toBe('s');
    expect(persistable.rooms).toHaveLength(1);
  });
});

describe('toPlannerPlan', () => {
  it('builds drawings from rows, preserving their order', () => {
    const plan = toPlannerPlan('proj_1', JSON.stringify({ summary: 's' }), [
      row({ id: 'plimg_a', floor: 'Ground floor' }),
      row({ id: 'plimg_b', floor: 'First floor', drawing_type: 'electrical' }),
    ]);

    expect(plan?.floorPlans.map((d) => d.id)).toEqual(['plimg_a', 'plimg_b']);
    expect(plan?.floorPlans[1]).toEqual({
      id: 'plimg_b',
      floor: 'First floor',
      drawingType: 'electrical',
      url: '/api/v1/projects/proj_1/ai-planner/images/plimg_b',
      contentType: 'image/png',
      bytes: 1024,
    });
  });

  // Legacy sessions stored {floor, drawingType} stubs whose pixels never
  // existed. They must load as an empty gallery, not as broken tiles.
  it('ignores a legacy floorPlans key inside result_json', () => {
    const legacy = JSON.stringify({
      summary: 's',
      floorPlans: [{ floor: 'Ground floor', drawingType: 'floor-plan' }],
    });

    const plan = toPlannerPlan('proj_1', legacy, []);

    expect(plan?.floorPlans).toEqual([]);
  });

  it('returns null for unparseable result_json rather than throwing', () => {
    expect(toPlannerPlan('proj_1', 'not json', [])).toBeNull();
    expect(toPlannerPlan('proj_1', '"a string"', [])).toBeNull();
  });

  it('coerces every missing text field to an empty string', () => {
    const plan = toPlannerPlan('proj_1', '{}', []);

    expect(plan).toEqual({
      summary: '',
      rooms: [],
      extraInfo: '',
      estimatedCost: '',
      vastuScore: '',
      nextStep: '',
      // Nothing to infer them from: no persisted floors, no rows, no rooms.
      floors: [],
      floorPlans: [],
    });
  });

  it('falls back to the floors its drawings mention when none were persisted', () => {
    const plan = toPlannerPlan(
      'proj_1',
      JSON.stringify({
        rooms: [{ name: 'Master bedroom', floor: 'First floor' }],
      }),
      [
        {
          id: 'plimg_1',
          floor: 'Ground floor',
          drawing_type: 'floor-plan',
          content_type: 'image/png',
          bytes: 3,
        },
      ],
    );

    expect(plan?.floors).toEqual(['Ground floor', 'First floor']);
  });

  it('drops non-object room entries instead of emitting holes', () => {
    const plan = toPlannerPlan(
      'proj_1',
      JSON.stringify({ rooms: [null, 'nope', { name: 'Living' }] }),
      [],
    );

    expect(plan?.rooms).toEqual([{ name: 'Living', size: '', floor: '' }]);
  });
});
