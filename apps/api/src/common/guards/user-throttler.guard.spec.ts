import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  INestApplication,
  Injectable,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, Throttle } from '@nestjs/throttler';
import request from 'supertest';
import { UserThrottlerGuard, resolveTracker } from './user-throttler.guard.js';

describe('resolveTracker', () => {
  it('tracks authenticated requests by user id', () => {
    expect(resolveTracker({ user: { id: 'user-1' }, ip: '1.2.3.4' })).toBe(
      'user-1',
    );
  });

  it('falls back to the client IP when anonymous', () => {
    expect(resolveTracker({ ip: '1.2.3.4' })).toBe('1.2.3.4');
  });

  it('falls back to the IP when the user has no id', () => {
    expect(resolveTracker({ user: {}, ip: '1.2.3.4' })).toBe('1.2.3.4');
  });

  it('returns "unknown" when neither is available', () => {
    expect(resolveTracker({})).toBe('unknown');
  });
});

// Stands in for JwtAuthGuard: populates req.user so the throttler can bucket
// per user. Reads the id from a header so tests can switch identities.
@Injectable()
class FakeAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      user?: { id: string };
    }>();
    const userId = req.headers['x-user'];
    if (typeof userId === 'string') {
      req.user = { id: userId };
    }
    return true;
  }
}

@Controller('probe')
class ProbeController {
  @Throttle({ default: { ttl: 60_000, limit: 2 } })
  @Get()
  ping() {
    return { ok: true };
  }
}

describe('UserThrottlerGuard (integration)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 100 }]),
      ],
      controllers: [ProbeController],
      providers: [
        // Same order as AppModule: auth first, then throttling.
        { provide: APP_GUARD, useClass: FakeAuthGuard },
        { provide: APP_GUARD, useClass: UserThrottlerGuard },
      ],
    }).compile();

    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('allows requests up to the limit, then returns 429', async () => {
    await request(app.getHttpServer()).get('/probe').expect(200);
    await request(app.getHttpServer()).get('/probe').expect(200);
    await request(app.getHttpServer()).get('/probe').expect(429);
  });

  it('gives each authenticated user their own bucket', async () => {
    const alice = () =>
      request(app.getHttpServer()).get('/probe').set('x-user', 'alice');

    await alice().expect(200);
    await alice().expect(200);
    await alice().expect(429); // alice exhausted her limit

    // bob shares alice's IP but must NOT be affected — this is what the
    // custom tracker buys us over the default IP-only guard.
    await request(app.getHttpServer())
      .get('/probe')
      .set('x-user', 'bob')
      .expect(200);
  });
});
