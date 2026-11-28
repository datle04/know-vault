import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { HIGHLIGHT_COLORS } from '../../../domain/highlight/highlight-color.js';
import { MAX_HIGHLIGHT_LENGTH } from '../../../domain/highlight/highlight-range.vo.js';

export class CreateHighlightDto {
  @IsInt()
  @Min(0)
  startPos!: number;

  @IsInt()
  @Min(1)
  endPos!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(MAX_HIGHLIGHT_LENGTH)
  text!: string;

  @IsIn([...HIGHLIGHT_COLORS])
  @IsOptional()
  color?: string;
}
