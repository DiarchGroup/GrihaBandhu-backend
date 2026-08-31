import { Module } from '@nestjs/common';
import { ConfigModule as NestConfigModule } from '@nestjs/config';
import {
  appConfig,
  databaseConfig,
  envFilePath,
  openaiConfig,
  otpConfig,
  twilioConfig,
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
        databaseConfig,
        openaiConfig,
        workosConfig,
        otpConfig,
        twilioConfig,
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
