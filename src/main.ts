import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { ConsoleLogger, RequestMethod } from '@nestjs/common';
import { findRedirectUriOriginMismatch } from './modules/auth/auth-mode';
import { requestDiagnostics } from './infrastructure/diagnostics/request-diagnostics.middleware';
import helmet from 'helmet';
import compression from 'compression';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    logger: new ConsoleLogger({
      prefix: 'GRIHABANDHU',
    }),
  });
  const logger = new ConsoleLogger('Bootstrap');
  app.use(requestDiagnostics);

  // CSP is disabled for now: a default strict policy would block the
  // still-public Swagger UI at /api/docs. Tighten this once the real
  // frontend's asset origins are known.
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(compression());

  // /callback is excluded because it's the WorkOS AuthKit redirect target —
  // WORKOS_REDIRECT_URI must match it exactly.
  app.setGlobalPrefix('api/v1', {
    exclude: [{ path: 'callback', method: RequestMethod.GET }],
  });

  const configService = app.get(ConfigService);

  // Fail the boot rather than serve an app nobody can authenticate against.
  // Only enforced in production: development ignores WORKOS_REDIRECT_URI and
  // uses the frontend's localhost origin (see resolveWorkosRedirectUri).
  if (configService.get<string>('app.nodeEnv') === 'production') {
    const mismatch = findRedirectUriOriginMismatch(
      configService.get<string>('workos.redirectUri', ''),
      configService.get<string[]>('app.frontendUrls', []),
    );
    if (mismatch) {
      throw new Error(`Invalid WorkOS redirect configuration. ${mismatch}`);
    }
  }

  // credentials: true is required because auth uses a session cookie
  // (wos_session), not a bearer token — a wildcard origin is not usable
  // together with credentialed requests anyway.
  app.enableCors({
    origin: configService.get<string[]>('app.frontendUrls', []),
    credentials: true,
    exposedHeaders: ['X-Request-ID'],
  });

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Grihabandhu API')
    .setDescription('API documentation for the Grihabandhu backend')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  const port = configService.get<number>('app.port', 3000);
  await app.listen(port);

  logger.verbose(`Application is running on: http://localhost:${port} 🚀`);
  logger.verbose(
    `Swagger documentation is running on: http://localhost:${port}/api/docs 📄`,
  );
}
void bootstrap();
