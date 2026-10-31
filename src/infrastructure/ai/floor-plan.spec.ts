import { clientOptions, pickSize } from './floor-plan-image.service';
import { buildPrompt } from './floor-plan-prompt';
import { parsePlot } from './langchain-ai.provider';

// Pure logic that runs before any LLM/image call — the parts most likely to
// silently produce a wrong drawing. No network, no mocks.
describe('floor-plan pure logic', () => {
  it('picks the canvas size closest to the plot ratio', () => {
    expect(pickSize(30, 40)).toBe('1024x1536'); // portrait
    expect(pickSize(40, 30)).toBe('1536x1024'); // landscape
    expect(pickSize(30, 30)).toBe('1024x1024'); // square
  });

  it('parses "WxD" plot strings and clamps to 15..100', () => {
    expect(parsePlot('30x40')).toEqual({ plotWidth: 30, plotDepth: 40 });
    expect(parsePlot('40×60')).toEqual({ plotWidth: 40, plotDepth: 60 });
    expect(parsePlot('5x200')).toEqual({ plotWidth: 15, plotDepth: 100 });
  });

  it('treats a bare number as sqft area', () => {
    const { plotWidth, plotDepth } = parsePlot('1200');
    expect(plotWidth * plotDepth).toBeGreaterThan(900);
    expect(plotWidth).toBeGreaterThanOrEqual(15);
  });

  it('falls back to a default plot when unparseable', () => {
    expect(parsePlot(undefined)).toEqual({ plotWidth: 30, plotDepth: 40 });
    expect(parsePlot('big')).toEqual({ plotWidth: 30, plotDepth: 40 });
  });

  it('embeds floor label and drawing type in the prompt title block', () => {
    const prompt = buildPrompt({
      plotWidth: 30,
      plotDepth: 40,
      unit: 'ft',
      facing: 'east',
      floorLabel: 'First floor',
      drawingType: 'electrical',
      bedrooms: 3,
      bathrooms: 2,
      kitchenStyle: 'open',
      rooms: ['Bedroom 1', 'Bedroom 2'],
    });
    expect(prompt).toContain('First floor');
    expect(prompt).toContain('Electrical Layout');
    expect(prompt).not.toMatch(/^-\s*$/m); // no bare empty bullets
  });

  it('locks rooms to this floor and forbids unlisted specials', () => {
    const prompt = buildPrompt({
      plotWidth: 30,
      plotDepth: 40,
      unit: 'ft',
      facing: 'east',
      floorLabel: 'Ground floor',
      drawingType: 'floor-plan',
      bedrooms: 3,
      bathrooms: 2,
      kitchenStyle: 'open',
      rooms: ['Living room', 'Kitchen'],
      layoutLock:
        'Rooms on THIS floor only: Living room, Kitchen. Do NOT draw rooms that belong on other floors (First floor).',
    });
    expect(prompt).toContain('Living room, Kitchen');
    expect(prompt).toContain('LAYOUT LOCK');
    expect(prompt).toMatch(/No rooms that are not listed for this floor/i);
  });

  it('requires wall fidelity when editing from a reference floor plan', () => {
    const prompt = buildPrompt({
      plotWidth: 30,
      plotDepth: 40,
      unit: 'ft',
      facing: 'east',
      floorLabel: 'Ground floor',
      drawingType: 'electrical',
      bedrooms: 3,
      bathrooms: 2,
      kitchenStyle: 'open',
      rooms: ['Living room', 'Kitchen'],
      fromReference: true,
    });
    expect(prompt).toMatch(/REFERENCE IMAGE RULES/i);
    expect(prompt).toMatch(/EXACT same exterior walls/i);
    expect(prompt).toMatch(/Do NOT redesign/i);
  });
});

// An uncertain paid request must not be replayed automatically. Missing floors
// remain visible and explicitly recoverable through durable planner jobs.
describe('clientOptions', () => {
  it('disables automatic paid-call retries when the first outcome may be uncertain', () => {
    expect(clientOptions('sk-test').maxRetries).toBe(0);
  });

  it('still bounds a single attempt', () => {
    expect(clientOptions('sk-test').timeout).toBeGreaterThan(0);
  });
});
