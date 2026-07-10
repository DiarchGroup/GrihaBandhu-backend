import { registerAs } from '@nestjs/config';

export interface AppConfig {
  nodeEnv: string;
  port: number;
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
}

export const appConfig = registerAs('app', (): AppConfig => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.PORT ?? '3000', 10),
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

export const workosConfig = registerAs('workos', (): WorkosConfig => ({
  apiKey: process.env.WORKOS_API_KEY ?? '',
  clientId: process.env.WORKOS_CLIENT_ID ?? '',
}));
