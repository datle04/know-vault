import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { ArticleHighlightsController } from './article-highlights.controller.js';
import { HighlightsController } from './highlights.controller.js';
import { HighlightsService } from './highlights.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';

const mockService = { create: vi.fn(), delete: vi.fn() };

const body = { startPos: 2, endPos: 8, text: 'B-tree' };

describe('Highlights controllers (integration)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ArticleHighlightsController, HighlightsController],
      providers: [{ provide: HighlightsService, useValue: mockService }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          req.user = { id: 'user-1', email: 'test@example.com' };
          return true;
        },
      })
      .compile();

    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('POST passes the path article id and the JWT user', async () => {
    mockService.create.mockResolvedValue({ id: 'hl-1' });

    await request(app.getHttpServer())
      .post('/articles/art-1/highlights')
      .send(body)
      .expect(201);

    expect(mockService.create).toHaveBeenCalledWith('art-1', body, 'user-1');
  });

  // Golden rule #3 at the HTTP boundary: a client cannot smuggle a userId.
  it('POST rejects a body carrying userId', async () => {
    await request(app.getHttpServer())
      .post('/articles/art-1/highlights')
      .send({ ...body, userId: 'someone-else' })
      .expect(400);

    expect(mockService.create).not.toHaveBeenCalled();
  });

  it('POST rejects an articleId smuggled in the body', async () => {
    await request(app.getHttpServer())
      .post('/articles/art-1/highlights')
      .send({ ...body, articleId: 'other-article' })
      .expect(400);
  });

  it('POST rejects a non-integer offset', async () => {
    await request(app.getHttpServer())
      .post('/articles/art-1/highlights')
      .send({ ...body, startPos: 2.5 })
      .expect(400);
  });

  it('POST rejects an unknown color', async () => {
    await request(app.getHttpServer())
      .post('/articles/art-1/highlights')
      .send({ ...body, color: 'orange' })
      .expect(400);
  });

  it('DELETE returns 204', async () => {
    mockService.delete.mockResolvedValue(undefined);

    await request(app.getHttpServer()).delete('/highlights/hl-1').expect(204);
    expect(mockService.delete).toHaveBeenCalledWith('hl-1', 'user-1');
  });
});
