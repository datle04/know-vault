import {
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator.js';
import { HighlightsService } from './highlights.service.js';

@UseGuards(JwtAuthGuard)
@Controller('highlights')
export class HighlightsController {
  constructor(private readonly highlights: HighlightsService) {}

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  delete(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.highlights.delete(id, user.id);
  }
}
