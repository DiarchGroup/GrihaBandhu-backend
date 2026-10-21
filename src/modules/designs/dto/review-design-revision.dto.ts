import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsString, Length } from 'class-validator';

export class ReviewDesignRevisionDto {
  @ApiProperty({ enum: ['In review', 'Completed', 'Rejected'] })
  @IsIn(['In review', 'Completed', 'Rejected'])
  status: string;

  @ApiProperty({ enum: ['Submitted', 'In review'] })
  @IsIn(['Submitted', 'In review'])
  expectedStatus: string;

  @ApiProperty({ example: 'We are checking the requested kitchen changes.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(3, 5000)
  note: string;
}
