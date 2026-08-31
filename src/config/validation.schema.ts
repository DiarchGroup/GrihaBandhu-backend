import * as Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  FRONTEND_URLS: Joi.string().allow('').default('http://localhost:3001'),

  DATABASE_HOST: Joi.string().default('localhost'),
  DATABASE_PORT: Joi.number().port().default(5432),
  DATABASE_USER: Joi.string().default('postgres'),
  DATABASE_PASSWORD: Joi.string().allow('').required(),
  DATABASE_NAME: Joi.string().default('grihabandhu'),
  DATABASE_SSL: Joi.boolean().default(false),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgresql', 'postgres'] })
    .required(),

  // AI planner is optional: without a key the app boots with a stub provider.
  OPENAI_API_KEY: Joi.string().allow('').default(''),
  OPENAI_CHAT_MODEL: Joi.string().default('gpt-5.4-mini'),
  OPENAI_IMAGE_MODEL: Joi.string().default('gpt-image-1'),

  WORKOS_API_KEY: Joi.string().required(),
  WORKOS_CLIENT_ID: Joi.string().required(),
  WORKOS_WEBHOOK_SECRET: Joi.string().required(),
  WORKOS_REDIRECT_URI: Joi.string()
    .uri()
    .allow('')
    .default('http://localhost:3000/callback'),
  WORKOS_COOKIE_PASSWORD: Joi.string().min(32).required(),
  WORKOS_DEMO_ORGANIZATION_ID: Joi.string().required(),

  // OTP delivery is stub-only (dev/testing) unless explicitly switched to a
  // real provider — defaulting to 'stub' means an environment that never
  // sets this var is completely unaffected.
  OTP_PROVIDER: Joi.string().valid('stub', 'twilio').default('stub'),
  // Twilio Verify is the supported OTP implementation. The legacy SMS-only
  // values remain allowed but are not required for the Verify flow.
  TWILIO_ACCOUNT_SID: Joi.string()
    .allow('')
    .when('OTP_PROVIDER', { is: 'twilio', then: Joi.string().required() })
    .default(''),
  TWILIO_AUTH_TOKEN: Joi.string()
    .allow('')
    .when('OTP_PROVIDER', { is: 'twilio', then: Joi.string().required() })
    .default(''),
  TWILIO_VERIFY_SERVICE_SID: Joi.string()
    .allow('')
    .when('OTP_PROVIDER', { is: 'twilio', then: Joi.string().required() })
    .default(''),
  TWILIO_PHONE_NUMBER: Joi.string().allow('').default(''),
  TWILIO_MESSAGING_SERVICE_SID: Joi.string().allow('').default(''),
  TWILIO_SMS_TEMPLATE: Joi.string().allow('').default(''),
});
