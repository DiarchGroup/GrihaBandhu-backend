import * as path from 'node:path';
import { registerAs } from '@nestjs/config';

const envFilePath = ['.env'];
const modeEnvFile = `.env.${process.env.NODE_ENV ?? 'development'}`;
if (modeEnvFile !== '.env') {
  envFilePath.push(modeEnvFile);
}

export { envFilePath };

function parseUrlList(value?: string): string[] {
  return (value ?? '')
    .split(',')
    .map((url) => url.trim())
    .filter((url) => url.length > 0);
}

function selectDefaultFrontendUrl(
  frontendUrls: string[],
  nodeEnv: string,
): string {
  if (frontendUrls.length === 0) {
    return nodeEnv === 'production'
      ? 'https://www.grihabandhu.com'
      : 'http://localhost:3001';
  }

  if (nodeEnv === 'production') {
    return (
      frontendUrls.find((url) => !url.includes('localhost')) ?? frontendUrls[0]
    );
  }

  return (
    frontendUrls.find((url) => url.includes('localhost')) ?? frontendUrls[0]
  );
}

export interface AppConfig {
  nodeEnv: string;
  port: number;
  frontendUrls: string[];
  defaultFrontendUrl: string;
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
  demoOrganizationId: string;
}

export const appConfig = registerAs('app', (): AppConfig => {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const frontendUrls = parseUrlList(process.env.FRONTEND_URLS);

  return {
    nodeEnv,
    port: parseInt(process.env.PORT ?? '3000', 10),
    frontendUrls,
    defaultFrontendUrl: selectDefaultFrontendUrl(frontendUrls, nodeEnv),
  };
});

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

export interface StorageConfig {
  // Absolute root directory for stored binary artifacts (planner drawings).
  localRoot: string;
  // Which ObjectStorage implementation storage.module.ts wires up.
  driver: 'local' | 's3';
  s3Bucket: string;
  awsRegion: string;
}

export const storageConfig = registerAs('storage', (): StorageConfig => ({
  // path.resolve leaves an absolute value untouched, so production can point
  // outside the git checkout that cd.yml pulls into.
  localRoot: path.resolve(process.env.STORAGE_LOCAL_ROOT ?? './var/storage'),
  driver: (process.env.STORAGE_DRIVER as 'local' | 's3' | undefined) ?? 'local',
  s3Bucket: process.env.STORAGE_S3_BUCKET ?? '',
  awsRegion: process.env.AWS_REGION ?? '',
}));

export const workosConfig = registerAs('workos', (): WorkosConfig => {
  const nodeEnv = process.env.NODE_ENV ?? 'development';

  return {
    apiKey: process.env.WORKOS_API_KEY ?? '',
    clientId: process.env.WORKOS_CLIENT_ID ?? '',
    webhookSecret: process.env.WORKOS_WEBHOOK_SECRET ?? '',
    redirectUri:
      process.env.WORKOS_REDIRECT_URI ??
      (nodeEnv === 'production'
        ? 'https://www.grihabandhu.com/callback'
        : 'http://localhost:3000/callback'),
    cookiePassword: process.env.WORKOS_COOKIE_PASSWORD ?? '',
    demoOrganizationId: process.env.WORKOS_DEMO_ORGANIZATION_ID ?? '',
  };
});

export interface OtpConfig {
  // 'stub' (default) or 'twilio' — see src/infrastructure/otp/otp.module.ts.
  provider: string;
}

export const otpConfig = registerAs('otp', (): OtpConfig => ({
  provider: process.env.OTP_PROVIDER ?? 'stub',
}));

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  verifyServiceSid: string;
  // Legacy SMS-only settings kept for compatibility during migration. They are
  // not used by the Twilio Verify implementation.
  phoneNumber: string;
  messagingServiceSid: string;
  smsTemplate: string;
}

export const twilioConfig = registerAs('twilio', (): TwilioConfig => ({
  accountSid: process.env.TWILIO_ACCOUNT_SID ?? '',
  authToken: process.env.TWILIO_AUTH_TOKEN ?? '',
  verifyServiceSid: process.env.TWILIO_VERIFY_SERVICE_SID ?? '',
  phoneNumber: process.env.TWILIO_PHONE_NUMBER ?? '',
  messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID ?? '',
  smsTemplate: process.env.TWILIO_SMS_TEMPLATE ?? '',
}));

export const diarch360Config = registerAs('diarch360', () => ({
  enabled: process.env.DIARCH360_CRM_ENABLED === 'true',
  baseUrl: process.env.DIARCH360_CRM_BASE_URL ?? '',
  token: process.env.DIARCH360_CRM_TOKEN ?? '',
  autoDispatchEnabled:
    process.env.DIARCH360_CRM_AUTO_DISPATCH_ENABLED === 'true',
  autoDispatchFrom: process.env.DIARCH360_CRM_AUTO_DISPATCH_FROM ?? '',
  autoIncludeReferences: (
    process.env.DIARCH360_CRM_AUTO_INCLUDE_REFERENCES ?? ''
  )
    .split(',')
    .filter(Boolean),
}));

export const plannerJobsConfig = registerAs('plannerJobs', () => ({
  workerEnabled: process.env.PLANNER_JOB_WORKER_ENABLED !== 'false',
}));
