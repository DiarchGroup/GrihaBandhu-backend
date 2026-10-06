
import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Min } from 'class-validator';

export class CreateMilestonesDto {
  @ApiProperty({
    example: 'project_123',
  })
  @IsString()
  project_id!: string;

  @ApiProperty({
    example: 'Foundation Work',
  })
  @IsString()
  title!: string;

  @ApiProperty({
    example: '01 Oct 2026',
  })
  @IsString()
  date_label!: string;

  @ApiProperty({
    example: 'Completed',
  })
  @IsString()
  status!: string;

  @ApiProperty({
    example: 1,
  })
  @IsInt()
  @Min(0)
  sort_order!: number;
}
