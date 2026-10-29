import * as Joi from 'joi';

export const validationSchema = Joi.object({
  DIARCH360_CRM_ENABLED: Joi.boolean().default(false),
  DIARCH360_CRM_AUTO_DISPATCH_ENABLED: Joi.boolean().default(false),
  DIARCH360_CRM_AUTO_DISPATCH_FROM: Joi.string()
    .isoDate()
    .strict()
    .pattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/)
    .when('DIARCH360_CRM_AUTO_DISPATCH_ENABLED', {
      is: true,
      then: Joi.required(),
      otherwise: Joi.optional().allow(''),
    }),
  DIARCH360_CRM_AUTO_INCLUDE_REFERENCES: Joi.string()
    .pattern(
      /^(contact_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})(,contact_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}){0,19}$/,
    )
    .allow('')
    .default(''),
  DIARCH360_CRM_BASE_URL: Joi.string()
    .uri({ scheme: ['https', 'http'] })
    .allow('')
    .default(''),
  DIARCH360_CRM_TOKEN: Joi.string().allow('').default(''),
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PLANNER_JOB_WORKER_ENABLED: Joi.boolean().default(true),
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
  OPENAI_IMAGE_MODEL: Joi.string().default('gpt-image-2'),

  // Where generated planner drawings are written. Relative paths resolve
  // against the process cwd. This directory is the durable store until an S3
  // driver exists, so production needs an absolute path outside the deployed
  // checkout or drawings do not survive a re-provision. See .env.example.
  STORAGE_LOCAL_ROOT: Joi.string().default('./var/storage'),
  STORAGE_DRIVER: Joi.string().valid('local', 's3').default('local'),
  // Required only when STORAGE_DRIVER=s3.
  STORAGE_S3_BUCKET: Joi.string().when('STORAGE_DRIVER', {
    is: 's3',
    then: Joi.required(),
    otherwise: Joi.optional().allow(''),
  }),
  AWS_REGION: Joi.string().when('STORAGE_DRIVER', {
    is: 's3',
    then: Joi.required(),
    otherwise: Joi.optional().allow(''),
  }),

  WORKOS_API_KEY: Joi.string().required(),
  WORKOS_CLIENT_ID: Joi.string().required(),
  WORKOS_WEBHOOK_SECRET: Joi.string().required(),
  // Must be a frontend origin, not the backend's — the callback sets the
  // wos_session cookie. This default is applied over app.config.ts's own
  // fallback, so it has to be the frontend's dev port (3001), not the
  // backend's (3000). Production is checked against FRONTEND_URLS at boot.
  WORKOS_REDIRECT_URI: Joi.string()
    .uri()
    .allow('')
    .default('http://localhost:3001/callback'),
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
