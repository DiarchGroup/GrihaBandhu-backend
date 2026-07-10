import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { ConsoleLogger } from '@nestjs/common';
import morgan from 'morgan';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    logger: new ConsoleLogger({
      prefix: 'GRIHABANDHU',
    }),
  });
  const logger = new ConsoleLogger('Bootstrap');
  app.use(morgan('dev'));

  const configService = app.get(ConfigService);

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
