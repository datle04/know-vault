import { IsOptional, IsString } from 'class-validator';

export class ListNotesQueryDto {
  @IsOptional()
  @IsString()
  articleId?: string;

  @IsOptional()
  @IsString()
  conceptId?: string;
}
