import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FloorPlanImageService } from './floor-plan-image.service';
import type { FloorPlanRequest } from './floor-plan-prompt';
const input: FloorPlanRequest = {
  plotWidth: 30,
  plotDepth: 40,
  unit: 'ft',
  facing: 'north',
  floorLabel: 'private-customer-floor',
  drawingType: 'electrical',
  bedrooms: 2,
  bathrooms: 2,
  kitchenStyle: 'separate',
  rooms: ['private-room'],
};
describe('uncertain aligned image requests', () => {
  it('never starts a second paid text request after an uncertain edit and logs no provider text or free input', async () => {
    const service = new FloorPlanImageService(new ConfigService());
    const generated = jest
      .spyOn(service, 'generate')
      .mockResolvedValue('unused');
    const edited = jest
      .spyOn(service, 'editFromReference')
      .mockRejectedValue(new Error('private-provider-token'));
    const logged = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    try {
      await expect(
        service.generateAligned(input, 'fixture-reference'),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(edited).toHaveBeenCalledTimes(1);
      expect(generated).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalledWith(
        JSON.stringify({
          event: 'planner_image_edit_uncertain',
          reason: 'provider_outcome_uncertain',
        }),
      );
      const raw = JSON.stringify(logged.mock.calls);
      expect(raw).not.toContain('private-provider-token');
      expect(raw).not.toContain('private-customer-floor');
      expect(raw).not.toContain('private-room');
    } finally {
      logged.mockRestore();
    }
  });
  it('preserves the text-only path when no reference edit was requested', async () => {
    const service = new FloorPlanImageService(new ConfigService());
    const generated = jest
      .spyOn(service, 'generate')
      .mockResolvedValue('fixture-image');
    const edited = jest
      .spyOn(service, 'editFromReference')
      .mockResolvedValue('unused');
    await expect(service.generateAligned(input, null)).resolves.toBe(
      'fixture-image',
    );
    expect(generated).toHaveBeenCalledTimes(1);
    expect(edited).not.toHaveBeenCalled();
  });
});
