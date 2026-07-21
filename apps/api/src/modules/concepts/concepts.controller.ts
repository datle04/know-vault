import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator.js';
import { ConceptsService } from './concepts.service.js';
import { ListConceptsQueryDto } from './dto/list-concepts-query.dto.js';
import { CreateConceptLinkDto } from './dto/create-concept-link.dto.js';

@UseGuards(JwtAuthGuard)
@Controller('concepts')
export class ConceptsController {
  constructor(private readonly conceptsService: ConceptsService) {}

  @Get()
  findAll(
    @Query() query: ListConceptsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.conceptsService.findAll(user.id, query);
  }

  // MUST stay above @Get(':id') — otherwise "graph" is captured as an id.
  @Get('graph')
  findGraph(@CurrentUser() user: AuthenticatedUser) {
    return this.conceptsService.findGraph(user.id);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.conceptsService.findOne(id, user.id);
  }

  @Get(':id/related')
  findRelated(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.conceptsService.findRelated(id, user.id);
  }

  @Post(':id/link')
  createLink(
    @Param('id') id: string,
    @Body() dto: CreateConceptLinkDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.conceptsService.createLink(id, user.id, dto);
  }

  @Get(':id/similar')
  findSimilar(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.conceptsService.findSimilar(id, user.id);
  }

  @Delete(':sourceId/link/:targetId')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteLink(
    @Param('sourceId') sourceId: string,
    @Param('targetId') targetId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.conceptsService.deleteLink(sourceId, targetId, user.id);
  }
}
