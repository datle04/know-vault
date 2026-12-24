import {
  IsOptional,
  IsString,
  IsInt,
  Min,
  Max,
  IsIn,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

const STATUSES = ['PENDING', 'PROCESSING', 'PROCESSED', 'FAILED'] as const;
export type ArticleStatusFilter = (typeof STATUSES)[number];

export class ListArticlesQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsIn(STATUSES)
  status?: ArticleStatusFilter;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 20;
}
