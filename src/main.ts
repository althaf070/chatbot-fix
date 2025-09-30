import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setupSwagger } from './common/swagger/swagger.config';
import * as compression from 'compression';
import * as cookieParser from 'cookie-parser';
import * as express from 'express';
import { join } from 'path';
import { AllExceptionsFilter } from './common/filter/all-exceptions.filter';
import { Logger, ValidationPipe } from '@nestjs/common';
import { PaginationInterceptor } from './common/interceptors/pagination-interceptor';
import { ResponseFormatterInterceptor } from './common/interceptors/response-formatter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });
  app.use(express.json({ limit: '150mb' })); // increase JSON body limit
  app.use(express.urlencoded({ limit: '150mb', extended: true }))
  app.use(compression());
  app.use(cookieParser());
  app.enableCors({
    origin: ["https://broadcast.theark.ae","http://localhost:3000"], // ✅ your frontend domain
    methods: "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS",
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization"],
  });
  app.setGlobalPrefix('api');
  app.use('/uploads', express.static(join(process.cwd(), 'uploads')));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: false, // Allow extra properties but ignore them
      transform: true,
      skipMissingProperties: false,
    }),
  );

  setupSwagger(app);

  app.useGlobalInterceptors(
    new PaginationInterceptor(),
    new ResponseFormatterInterceptor(),
  );
  
  app.useGlobalFilters(new AllExceptionsFilter());

  const port = process.env.PORT || 4000;
  await app.listen(port);
  Logger.log(`🚀 Application running on: http://localhost:${port}`, 'Bootstrap');
}

bootstrap();
