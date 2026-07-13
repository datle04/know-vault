import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Behind a reverse proxy (Render), req.ip is the proxy's address unless we
  // trust X-Forwarded-For. Without this, every client shares one IP bucket and
  // an IP-based limit would lock out all users at once.
  // Only in production: trusting the header without a proxy in front lets a
  // client spoof its IP and bypass the limit entirely.
  if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Secure defaults: CSP, HSTS, X-Frame-Options, X-Content-Type-Options, etc.
  // Baseline requirement (CLAUDE.md §Security #8) that was never wired up.
  app.use(helmet());

  app.use(cookieParser());

  app.enableCors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3000',
    credentials: true,
  });

  const port = process.env.PORT ?? 3001;
  await app.listen(port);
}

bootstrap();
