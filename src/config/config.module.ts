import { Module } from '@nestjs/common';
import { ConfigModule as NestConfigModule } from '@nestjs/config';
import {
  appConfig,
  databaseConfig,
  openaiConfig,
  workosConfig,
} from './app.config';
import { validationSchema } from './validation.schema';

const envFilePath = ['.env'];
const modeEnvFile = `.env.${process.env.NODE_ENV ?? 'development'}`;
if (modeEnvFile !== '.env') {
  envFilePath.push(modeEnvFile);
}

@Module({
  imports: [
    NestConfigModule.forRoot({
      isGlobal: true,
      envFilePath,
      load: [appConfig, databaseConfig, openaiConfig, workosConfig],
      validationSchema,
      validationOptions: {
        allowUnknown: true,
        abortEarly: false,
      },
    }),
  ],
})
export class ConfigModule {}
