import { ConfigService } from '@nestjs/config';
import { validationSchema } from '../../config/validation.schema';
import { ContactCrmDispatchState } from './contact-crm-dispatch-state';

const required = {
  DATABASE_PASSWORD: '',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/isolated',
  WORKOS_API_KEY: 'isolated',
  WORKOS_CLIENT_ID: 'isolated',
  WORKOS_WEBHOOK_SECRET: 'isolated',
  WORKOS_COOKIE_PASSWORD: 'isolated-fixture-'.repeat(3),
  WORKOS_DEMO_ORGANIZATION_ID: 'isolated',
};
describe('automatic dispatch activation boundary', () => {
  it('defaults automatic delivery off and rejects activation without a stable cutoff', () => {
    expect(validationSchema.validate(required).error).toBeUndefined();
    expect(
      validationSchema.validate({
        ...required,
        DIARCH360_CRM_AUTO_DISPATCH_ENABLED: true,
      }).error,
    ).toBeDefined();
    expect(
      new ContactCrmDispatchState(new ConfigService()).snapshot(),
    ).toMatchObject({ enabled: false, from: null });
  });
  it.each([
    'yesterday',
    '2026-10-21',
    '2026-10-21T00:00:00+05:30',
    '2026-99-21T00:00:00Z',
  ])('rejects ambiguous or malformed cutoff %s', (from) => {
    expect(
      validationSchema.validate({
        ...required,
        DIARCH360_CRM_AUTO_DISPATCH_ENABLED: true,
        DIARCH360_CRM_AUTO_DISPATCH_FROM: from,
      }).error,
    ).toBeDefined();
  });
  it('allows only bounded exact enquiry references and never client-selected tenants', () => {
    const reference = 'contact_a364087b-e862-4d9e-80bd-e8d37ca549e7';
    const input = {
      ...required,
      DIARCH360_CRM_AUTO_DISPATCH_ENABLED: true,
      DIARCH360_CRM_AUTO_DISPATCH_FROM: '2026-10-21T00:00:00Z',
      DIARCH360_CRM_AUTO_INCLUDE_REFERENCES: reference,
    };
    expect(validationSchema.validate(input).error).toBeUndefined();
    for (const value of [
      '*',
      'contact_foreign',
      Array(21).fill(reference).join(','),
    ])
      expect(
        validationSchema.validate({
          ...input,
          DIARCH360_CRM_AUTO_INCLUDE_REFERENCES: value,
        }).error,
      ).toBeDefined();
  });
});
