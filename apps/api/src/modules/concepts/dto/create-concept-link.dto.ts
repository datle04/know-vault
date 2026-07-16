import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

const RELATIONS = [
  'RELATED',
  'PREREQUISITE',
  'EXAMPLE_OF',
  'CONTRADICTS',
  'EXTENDS',
];

export class CreateConceptLinkDto {
  @IsString()
  targetId!: string;

  @IsOptional()
  @IsIn(RELATIONS)
  relation?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  strength?: number;
}
