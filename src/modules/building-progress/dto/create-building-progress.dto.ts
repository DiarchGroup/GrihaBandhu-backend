import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class CreateBuildingProgressDto {
    @ApiProperty({ example: 'project_123' ,})
    @IsString()
    projectId!: string;

    @ApiProperty({ example: 'Foundation Work',})
    @IsString()
    title!: string;

    @ApiPropertyOptional({ example: 'Foundation work has been Completed.',})
    @IsOptional()
    @IsString()
    description?: string;

    @ApiProperty({ example: 'Completed',})
    @IsString()
    status!: string;

    @ApiProperty({ example: 25, minimum: 0, maximum: 100,})
    @IsInt()
    @Min(0)
    @Max(100)
    progress!: number;

    @ApiProperty({ example: 1,})
    @IsInt()
    sortOrder!: number;



}