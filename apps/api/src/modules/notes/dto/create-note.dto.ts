import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class CreateNoteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50000)
  content!: string;

  // Required when highlightId is sent: a highlight lives on an article, and
  // resolving which one would mean reading another aggregate here.
  @ValidateIf((o: CreateNoteDto) => o.highlightId !== undefined)
  @IsString()
  @IsOptional()
  articleId?: string;

  @IsString()
  @IsOptional()
  highlightId?: string;

  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(20)
  @IsOptional()
  conceptIds?: string[];
}
