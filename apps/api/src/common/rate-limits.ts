const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Static rate limits.
 *
 * These are constants rather than env-driven values on purpose: @Throttle
 * decorators are evaluated while the module graph is imported, which happens
 * before ConfigModule reads .env — a process.env lookup here would silently
 * fall back to its default. Env-configurable limits would require
 * ThrottlerModule.forRootAsync with named throttlers. See ADR-0008.
 */
export const RATE_LIMITS = {
  /** Brute-force protection. Tracked per IP — there is no account yet. */
  login: { ttl: MINUTE, limit: 5 },
  register: { ttl: HOUR, limit: 3 },

  /** AI cost protection. Tracked per user — cost is a per-account concern. */
  aiEvaluate: { ttl: DAY, limit: 50 },
  aiArticleSave: { ttl: DAY, limit: 100 },
  /** Reprocessing runs the whole pipeline again, so it is an AI cost. */
  aiArticleReprocess: { ttl: DAY, limit: 20 },
};
