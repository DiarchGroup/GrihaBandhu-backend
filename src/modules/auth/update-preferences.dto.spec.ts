import { validate } from 'class-validator';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';

describe('UpdatePreferencesDto', () => {
  it('accepts a valid boolean', async () => {
    const dto = new UpdatePreferencesDto();
    dto.skipLandingPage = true;
    const errors = await validate(dto);
    expect(errors.length).toBe(0);
  });

  it('rejects missing or non-boolean values', async () => {
    const dto = new UpdatePreferencesDto();
    // missing
    let errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);

    // wrong type
    dto.skipLandingPage = 'yes' as unknown as boolean;
    errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });
});
