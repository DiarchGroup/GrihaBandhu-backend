import * as Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  FRONTEND_URLS: Joi.string().required(),

  DATABASE_HOST: Joi.string().default('localhost'),
  DATABASE_PORT: Joi.number().port().default(5432),
  DATABASE_USER: Joi.string().default('postgres'),
  DATABASE_PASSWORD: Joi.string().allow('').required(),
  DATABASE_NAME: Joi.string().default('grihabandhu'),
  DATABASE_SSL: Joi.boolean().default(false),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgresql', 'postgres'] })
    .required(),

  WORKOS_API_KEY: Joi.string().required(),
  WORKOS_CLIENT_ID: Joi.string().required(),
  WORKOS_WEBHOOK_SECRET: Joi.string().required(),
  WORKOS_REDIRECT_URI: Joi.string().uri().required(),
  WORKOS_COOKIE_PASSWORD: Joi.string().min(32).required(),
});
