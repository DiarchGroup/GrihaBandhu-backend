import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsString, Length, IsOptional, IsUUID } from 'class-validator';

export const REVISION_DRAWING_TYPES = [
  '2D floor plan',
  '3D elevation',
  'Electrical layout',
  'Plumbing layout',
  'Vastu plan',
  'floor-plan',
  'elevation',
  'electrical',
  'plumbing',
  'vastu',
];
export class CreateDesignRevisionDto {
  @ApiProperty({
    required: false,
    description: 'Retry key for a single request',
  })
  @IsOptional()
  @IsUUID()
  requestKey?: string;

  @ApiProperty({ enum: REVISION_DRAWING_TYPES })
  @IsIn(REVISION_DRAWING_TYPES)
  drawingType: string;

  @ApiProperty({ example: 'Please move the kitchen wall 2 feet to the left' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(3, 5000)
  details: string;
}
