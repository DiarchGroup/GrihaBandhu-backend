import { Module } from '@nestjs/common';
import { ConfigModule as NestConfigModule } from '@nestjs/config';
import {
  appConfig,
  plannerJobsConfig,
  diarch360Config,
  databaseConfig,
  envFilePath,
  openaiConfig,
  otpConfig,
  twilioConfig,
  storageConfig,
  workosConfig,
} from './app.config';
import { validationSchema } from './validation.schema';

@Module({
  imports: [
    NestConfigModule.forRoot({
      isGlobal: true,
      envFilePath,
      load: [
        appConfig,
        plannerJobsConfig,
        diarch360Config,
        databaseConfig,
        openaiConfig,
        workosConfig,
        otpConfig,
        twilioConfig,
        storageConfig,
        workosConfig,
      ],
      validationSchema,
      validationOptions: {
        allowUnknown: true,
        abortEarly: false,
      },
    }),
  ],
})
export class ConfigModule {}
