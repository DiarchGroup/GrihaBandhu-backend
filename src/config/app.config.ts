import { registerAs } from '@nestjs/config';

export interface AppConfig {
  nodeEnv: string;
  port: number;
  frontendUrls: string[];
}

export interface DatabaseConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  name: string;
  ssl: boolean;
  url: string;
}

export interface WorkosConfig {
  apiKey: string;
  clientId: string;
  webhookSecret: string;
  redirectUri: string;
  cookiePassword: string;
}

export const appConfig = registerAs('app', (): AppConfig => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.PORT ?? '3000', 10),
  frontendUrls: (process.env.FRONTEND_URLS ?? '')
    .split(',')
    .map((url) => url.trim())
    .filter((url) => url.length > 0),
}));

export const databaseConfig = registerAs('database', (): DatabaseConfig => ({
  host: process.env.DATABASE_HOST ?? 'localhost',
  port: parseInt(process.env.DATABASE_PORT ?? '5432', 10),
  username: process.env.DATABASE_USER ?? 'postgres',
  password: process.env.DATABASE_PASSWORD ?? '',
  name: process.env.DATABASE_NAME ?? 'grihabandhu',
  ssl: process.env.DATABASE_SSL === 'true',
  url: process.env.DATABASE_URL ?? '',
}));

export interface OpenAiConfig {
  apiKey: string;
  // Chat/reasoning model for the LangChain ReAct planner agent.
  chatModel: string;
  // Text-to-image model for floor-plan drawings.
  imageModel: string;
}

export const openaiConfig = registerAs('openai', (): OpenAiConfig => ({
  apiKey: process.env.OPENAI_API_KEY ?? '',
  chatModel: process.env.OPENAI_CHAT_MODEL ?? 'gpt-5.4-mini',
  imageModel: process.env.OPENAI_IMAGE_MODEL ?? 'gpt-image-2',
}));

export const workosConfig = registerAs('workos', (): WorkosConfig => ({
  apiKey: process.env.WORKOS_API_KEY ?? '',
  clientId: process.env.WORKOS_CLIENT_ID ?? '',
  webhookSecret: process.env.WORKOS_WEBHOOK_SECRET ?? '',
  redirectUri: process.env.WORKOS_REDIRECT_URI ?? '',
  cookiePassword: process.env.WORKOS_COOKIE_PASSWORD ?? '',
}));
