import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './infrastructure/persistence/prisma.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { UserThrottlerGuard } from './common/guards/user-throttler.guard.js';
import { ArticlesModule } from './modules/articles/articles.module.js';
import { ExtensionModule } from './modules/extension/extension.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { ConceptsModule } from './modules/concepts/concepts.module.js';
import { NotesModule } from './modules/notes/notes.module.js';
import { HighlightsModule } from './modules/highlights/highlights.module.js';
import { SearchModule } from './modules/search/search.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Global baseline: 100 requests/minute per user (per IP when anonymous).
    // Individual routes tighten this with @Throttle — see ADR-0008.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 100 }]),
    PrismaModule,
    AuthModule,
    ArticlesModule,
    ExtensionModule,
    ReviewsModule,
    ConceptsModule,
    NotesModule,
    HighlightsModule,
    SearchModule,
  ],
  providers: [
    // Order matters: JwtAuthGuard populates req.user, which the throttler then
    // uses as the tracking key for authenticated requests.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
  ],
})
export class AppModule {}
