import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class EvaluateReviewDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(10000)
  userAnswer!: string;
}
