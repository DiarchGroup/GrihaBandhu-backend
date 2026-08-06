import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, MinLength } from 'class-validator';
import type { DrawingType } from '../../../infrastructure/ai/ai-provider.interface';

const DRAWING_TYPES: DrawingType[] = [
  'floor-plan',
  'electrical',
  'plumbing',
  'vastu',
  'elevation',
];

// One on-demand drawing for one floor of an existing planner session. The floor
// is named rather than referenced by image id: the id would pin the request to a
// specific floor-plan render, and regenerating that plan would invalidate it,
// whereas the label is what the session's preferences actually allocate rooms to.
export class CreatePlannerDrawingDto {
  @ApiProperty({ example: 'planner_abc123' })
  @IsString()
  @MinLength(1)
  sessionId: string;

  @ApiProperty({
    description:
      "Floor label as allocated by this session's preferences, e.g. 'Ground floor'.",
    example: 'Ground floor',
  })
  @IsString()
  @MinLength(1)
  floor: string;

  @ApiProperty({
    description:
      "Overlay types (electrical, plumbing, vastu) are edited from this floor's stored floor plan, so that plan must exist first. floor-plan and elevation are drawn from text.",
    enum: DRAWING_TYPES,
    example: 'electrical',
  })
  @IsIn(DRAWING_TYPES)
  drawingType: DrawingType;
}
