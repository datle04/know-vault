import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator.js';
import { HighlightsService } from './highlights.service.js';
import { CreateHighlightDto } from './dto/create-highlight.dto.js';

@UseGuards(JwtAuthGuard)
@Controller('articles/:articleId/highlights')
export class ArticleHighlightsController {
  constructor(private readonly highlights: HighlightsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Param('articleId') articleId: string,
    @Body() dto: CreateHighlightDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.highlights.create(articleId, dto, user.id);
  }
}
