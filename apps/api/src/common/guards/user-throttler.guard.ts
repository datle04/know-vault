import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

interface TrackableRequest {
  user?: { id?: string };
  ip?: string;
}

/**
 * Resolve the rate-limit bucket key for a request.
 *
 * Authenticated traffic is tracked per user — AI cost and fair use are
 * per-account concerns, and a user switching networks should not reset their
 * quota. Anonymous traffic falls back to the client IP, which is the only key
 * available for brute-force protection on login/register.
 */
export function resolveTracker(req: TrackableRequest): string {
  return req.user?.id ?? req.ip ?? 'unknown';
}

@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- must match ThrottlerGuard's base signature
    req: Record<string, any>,
  ): Promise<string> {
    return Promise.resolve(resolveTracker(req as TrackableRequest));
  }
}
