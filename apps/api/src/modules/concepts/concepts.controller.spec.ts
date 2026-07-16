import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { ConceptsController } from './concepts.controller.js';
import { ConceptsService } from './concepts.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';

const mockService = {
  findAll: vi.fn(),
  findOne: vi.fn(),
  findRelated: vi.fn(),
  findGraph: vi.fn(),
  createLink: vi.fn(),
  deleteLink: vi.fn(),
};

describe('ConceptsController (integration)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ConceptsController],
      providers: [{ provide: ConceptsService, useValue: mockService }],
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

  it('GET /concepts/graph hits the graph handler, not :id', async () => {
    mockService.findGraph.mockResolvedValue({ nodes: [], edges: [] });

    const res = await request(app.getHttpServer())
      .get('/concepts/graph')
      .expect(200);

    expect(res.body).toEqual({ nodes: [], edges: [] });
    expect(mockService.findGraph).toHaveBeenCalledWith('user-1');
    // Route-order regression guard: if @Get(':id') ever moves above
    // @Get('graph'), this assertion fails.
    expect(mockService.findOne).not.toHaveBeenCalled();
  });

  it('GET /concepts forwards the search query', async () => {
    mockService.findAll.mockResolvedValue({ concepts: [], total: 0 });

    await request(app.getHttpServer())
      .get('/concepts')
      .query({ search: 'cache' })
      .expect(200);

    expect(mockService.findAll).toHaveBeenCalledWith('user-1', {
      search: 'cache',
    });
  });

  it('POST /concepts/:id/link rejects an unknown relation', async () => {
    await request(app.getHttpServer())
      .post('/concepts/c1/link')
      .send({ targetId: 'c2', relation: 'BFF' })
      .expect(400);

    expect(mockService.createLink).not.toHaveBeenCalled();
  });

  it('POST /concepts/:id/link accepts a valid body', async () => {
    mockService.createLink.mockResolvedValue({
      sourceId: 'c1',
      targetId: 'c2',
      relation: 'RELATED',
      strength: 0.5,
      source: 'USER_CREATED',
    });

    await request(app.getHttpServer())
      .post('/concepts/c1/link')
      .send({ targetId: 'c2' })
      .expect(201);

    expect(mockService.createLink).toHaveBeenCalledWith('c1', 'user-1', {
      targetId: 'c2',
    });
  });

  it('DELETE /concepts/:sourceId/link/:targetId returns 204', async () => {
    mockService.deleteLink.mockResolvedValue(undefined);

    await request(app.getHttpServer())
      .delete('/concepts/c1/link/c2')
      .expect(204);

    expect(mockService.deleteLink).toHaveBeenCalledWith('c1', 'c2', 'user-1');
  });
});
