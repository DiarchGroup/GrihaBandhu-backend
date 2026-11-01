import { ConfigService } from '@nestjs/config';
import { LangchainAiProvider } from './langchain-ai.provider';
import type { FloorPlanImageService } from './floor-plan-image.service';
import type { PlannerPreferences } from './ai-provider.interface';

const PREFS: PlannerPreferences = {
  bhk: '3',
  kitchen: 'modular',
  specials: ['gym', 'home theatre'],
  features: [],
  vastu: 'north-facing',
  plotSize: '30x40',
  floors: 3,
};

type ImageCall = {
  floorLabel: string;
  drawingType: string;
  layoutLock: string;
};

const NARRATIVE = {
  summary: 'A 3BHK concept',
  extraInfo: '',
  estimatedCost: '80 lakh',
  vastuScore: '8/10',
  nextStep: 'Review with an architect',
};

// Builds a provider whose every model call is observable and offline. Pass
// `narrative` to control what the chat model "returns".
function providerWith(
  generate: jest.Mock,
  generateAligned = jest.fn(),
  narrative: unknown = NARRATIVE,
) {
  const config = {
    getOrThrow: (key: string) =>
      key === 'openai.imageModel' ? 'gpt-image-1' : 'sk-test',
  } as unknown as ConfigService;
  const imageService = {
    generate,
    generateAligned,
  } as unknown as FloorPlanImageService;
  const provider = new LangchainAiProvider(config, imageService);

  // These tests are about room placement, not the narrative. The chat model is
  // built inside the provider so there is nothing to inject — replace the
  // factory. Letting it reach the network would make the suite slow and
  // offline-hostile, and letting it fail would just exercise the fallback.
  (
    provider as unknown as { model: () => { invoke: () => Promise<unknown> } }
  ).model = () => ({
    invoke: () => Promise.resolve({ content: JSON.stringify(narrative) }),
  });

  return provider;
}

function recorder(): { generate: jest.Mock; calls: ImageCall[] } {
  const calls: ImageCall[] = [];
  const generate = jest.fn((input: ImageCall) => {
    calls.push(input);
    return Promise.resolve(Buffer.from(input.floorLabel).toString('base64'));
  });
  return { generate, calls };
}

describe('LangchainAiProvider.generatePlan', () => {
  // The whole point of the split: generate is text-only, so its request is short
  // and cannot lose a floor to a transient image failure.
  it('renders no images at all and lists every floor it covers', async () => {
    const generate = jest.fn();
    const generateAligned = jest.fn();

    const result = await providerWith(generate, generateAligned).generatePlan({
      ...PREFS,
      // Ignored on purpose: drawings are requested one at a time instead.
      drawingTypes: ['floor-plan', 'electrical', 'plumbing'],
    });

    expect(generate).not.toHaveBeenCalled();
    expect(generateAligned).not.toHaveBeenCalled();
    expect(result.floorPlans).toEqual([]);
    expect(result.floors).toEqual([
      'Ground floor',
      'First floor',
      'Second floor',
    ]);
  });

  // Placement is still decided once, here, for the whole house — that is what
  // stops the gym landing on every storey, and what lets a drawing requested
  // minutes later match the plan it belongs to.
  it('gives the gym to exactly one floor', async () => {
    const result = await providerWith(jest.fn()).generatePlan(PREFS);

    const gymFloors = result.rooms
      .filter((r) => /gym/i.test(r.name))
      .map((r) => r.floor);
    expect(gymFloors).toHaveLength(1);
  });

  // The model returns vastuScore as a bare number often enough that a strict
  // string schema threw and dropped the whole narrative — summary and cost
  // included — to the hardcoded fallback over one field's JSON type.
  it('keeps the model narrative when vastuScore comes back as a number', async () => {
    const provider = providerWith(jest.fn(), jest.fn(), {
      ...NARRATIVE,
      summary: 'Model-written summary',
      vastuScore: 8,
    });

    const result = await provider.generatePlan(PREFS);

    expect(result.vastuScore).toBe('8');
    expect(result.summary).toBe('Model-written summary');
  });
});

describe('LangchainAiProvider.generateDrawing', () => {
  it('passes the base plan through and describes the requested floor', async () => {
    const generateAligned = jest.fn().mockResolvedValue('overlay-b64');
    const provider = providerWith(jest.fn(), generateAligned);

    const out = await provider.generateDrawing(
      PREFS,
      'First floor',
      'electrical',
      'base-b64',
    );

    expect(out).toBe('overlay-b64');
    expect(generateAligned).toHaveBeenCalledWith(
      expect.objectContaining({
        floorLabel: 'First floor',
        drawingType: 'electrical',
      }),
      'base-b64',
    );
  });

  // Re-derivation must be stable across separate requests: the floor plan and its
  // overlay are now rendered minutes apart, so if the derived rooms or layout
  // lock drifted, the overlay would trace a floor that no longer matches.
  it('derives the same rooms and lock on every call for a floor', async () => {
    const { generate, calls } = recorder();
    const generateAligned = jest.fn().mockResolvedValue('x');
    const provider = providerWith(generate, generateAligned);

    await provider.generateDrawing(PREFS, 'First floor', 'floor-plan', null);
    await provider.generateDrawing(PREFS, 'First floor', 'plumbing', 'base');

    const [planRequest] = generateAligned.mock.calls[0] as [ImageCall];
    const [overlayRequest] = generateAligned.mock.calls[1] as [ImageCall];
    expect(overlayRequest.layoutLock).toBe(planRequest.layoutLock);
    expect((overlayRequest as unknown as { rooms: string[] }).rooms).toEqual(
      (planRequest as unknown as { rooms: string[] }).rooms,
    );
    // Both go through generateAligned; it decides internally that a floor plan
    // draws from text.
    expect(calls).toHaveLength(0);
  });

  it('rejects a floor the preferences do not allocate', async () => {
    await expect(
      providerWith(jest.fn()).generateDrawing(
        PREFS,
        'Basement',
        'vastu',
        'base',
      ),
    ).rejects.toThrow(/Unknown floor "Basement"/);
  });
});

describe('truthful unavailable narrative fallback', () => {
  it('does not fabricate Vastu assessment or turn the supplied budget into an estimate', async () => {
    const provider = providerWith(jest.fn());
    (
      provider as unknown as { model: () => { invoke: () => Promise<unknown> } }
    ).model = () => ({
      invoke: () =>
        Promise.reject(
          new Error('fixture provider unavailable with private data'),
        ),
    });
    const result = await provider.generatePlan({
      ...PREFS,
      vastu: 'strict',
      budget: '50 lakh',
    });
    expect(result.vastuScore).toBe('Not assessed');
    expect(result.estimatedCost).toBe(
      'User budget: 50 lakh. No cost estimate was generated.',
    );
    expect(result.extraInfo).toContain('Narrative generation was unavailable');
    expect(result.summary).not.toContain('private data');
  });
});
