import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsString,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CHANNELS } from '../channel-dispatcher';

export class NotificationPreferenceDto {
  @ApiProperty({
    example: 'payment.due',
    description: '"*" = default for all types',
  })
  @IsString()
  @MinLength(1)
  type: string;

  @ApiProperty({ enum: CHANNELS, example: 'EMAIL' })
  @IsIn(CHANNELS)
  channel: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  enabled: boolean;
}

export class UpdatePreferencesDto {
  @ApiProperty({ type: [NotificationPreferenceDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => NotificationPreferenceDto)
  preferences: NotificationPreferenceDto[];
}
