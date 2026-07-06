import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class AttemptReviewDto {
  @IsInt()
  @Min(0)
  @Max(5)
  quality!: number;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  userAnswer?: string;
}
