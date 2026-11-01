import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { PlannerPreferencesDto } from './planner-preferences.dto';
import { CreatePlannerDrawingDto } from './create-planner-drawing.dto';
export class GenerateJobDto extends PlannerPreferencesDto {
  @ApiProperty() @IsUUID('4') requestKey: string;
}
export class DrawingJobDto extends CreatePlannerDrawingDto {
  @ApiProperty() @IsUUID('4') requestKey: string;
}
