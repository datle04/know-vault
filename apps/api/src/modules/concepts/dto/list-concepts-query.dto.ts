import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ListConceptsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
