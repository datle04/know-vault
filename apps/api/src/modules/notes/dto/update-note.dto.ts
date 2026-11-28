import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateNoteDto {
  @IsString()
  @IsOptional()
  @MinLength(1)
  @MaxLength(50000)
  content?: string;

  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(20)
  @IsOptional()
  conceptIds?: string[];
}
