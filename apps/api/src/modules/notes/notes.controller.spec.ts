import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { NotesController } from './notes.controller.js';
import { NotesService } from './notes.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';

const mockService = {
  findAll: vi.fn(),
  findOne: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
};

describe('NotesController (integration)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [NotesController],
      providers: [{ provide: NotesService, useValue: mockService }],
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

  // Golden rule #3 at the HTTP boundary: a client cannot smuggle a userId.
  it('POST /notes rejects a body carrying userId', async () => {
    await request(app.getHttpServer())
      .post('/notes')
      .send({ content: 'A note', userId: 'someone-else' })
      .expect(400);

    expect(mockService.create).not.toHaveBeenCalled();
  });

  it('POST /notes rejects a highlight without its article', async () => {
    await request(app.getHttpServer())
      .post('/notes')
      .send({ content: 'A note', highlightId: 'hl-1' })
      .expect(400);

    expect(mockService.create).not.toHaveBeenCalled();
  });

  it('POST /notes passes the token user, returns 201', async () => {
    mockService.create.mockResolvedValue({ id: 'note-1' });

    await request(app.getHttpServer())
      .post('/notes')
      .send({ content: 'A note', articleId: 'a-1', highlightId: 'hl-1' })
      .expect(201);

    expect(mockService.create).toHaveBeenCalledWith(
      { content: 'A note', articleId: 'a-1', highlightId: 'hl-1' },
      'user-1',
    );
  });

  it('POST /notes rejects empty content', async () => {
    await request(app.getHttpServer())
      .post('/notes')
      .send({ content: '' })
      .expect(400);
  });

  it('GET /notes forwards both filters', async () => {
    mockService.findAll.mockResolvedValue({ notes: [], total: 0 });

    await request(app.getHttpServer())
      .get('/notes')
      .query({ articleId: 'a-1', conceptId: 'c-1' })
      .expect(200);

    expect(mockService.findAll).toHaveBeenCalledWith('user-1', {
      articleId: 'a-1',
      conceptId: 'c-1',
    });
  });

  it('PATCH /notes/:id forwards the partial body', async () => {
    mockService.update.mockResolvedValue({ id: 'note-1' });

    await request(app.getHttpServer())
      .patch('/notes/note-1')
      .send({ conceptIds: ['c1'] })
      .expect(200);

    expect(mockService.update).toHaveBeenCalledWith(
      'note-1',
      { conceptIds: ['c1'] },
      'user-1',
    );
  });

  it('DELETE /notes/:id returns 204', async () => {
    mockService.delete.mockResolvedValue(undefined);

    await request(app.getHttpServer()).delete('/notes/note-1').expect(204);

    expect(mockService.delete).toHaveBeenCalledWith('note-1', 'user-1');
  });
});
