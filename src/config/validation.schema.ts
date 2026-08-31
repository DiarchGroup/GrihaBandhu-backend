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
  OPENAI_IMAGE_MODEL: Joi.string().default('gpt-image-2'),

  // Set all three to enable Twilio Verify. The OTP module rejects partial
  // configuration and refuses the in-memory development provider in production.
  TWILIO_ACCOUNT_SID: Joi.string().allow('').default(''),
  TWILIO_AUTH_TOKEN: Joi.string().allow('').default(''),
  TWILIO_VERIFY_SERVICE_SID: Joi.string()
    .pattern(/^VA[0-9a-fA-F]{32}$/)
    .allow('')
    .default(''),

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
});
