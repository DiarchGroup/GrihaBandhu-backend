import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export const CONTACT_SOURCES = [
  'contact',
  'hero',
  'locations',
  'referral',
  'campaign',
] as const;
export const CONTACT_INTENTS = [
  'consultation',
  'construction',
  'design',
  'interiors',
  'takeover',
  'franchise',
  'general',
] as const;
export const CONTACT_TIMEFRAMES = [
  'exploring',
  'within-3-months',
  '3-6-months',
  'later',
] as const;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateContactMessageDto {
  @ApiProperty({ example: 'Jane Doe' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Transform(trim)
  name: string;

  @ApiProperty({ example: '+91 9876543210' })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  @Transform(trim)
  phone: string;

  @ApiPropertyOptional({ example: 'jane@example.com' })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  @Transform(trim)
  email?: string;

  @ApiPropertyOptional({ example: 'Mumbai' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(trim)
  city?: string;

  @ApiPropertyOptional({ example: '30 x 40 ft' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(trim)
  plotSize?: string;

  @ApiProperty({ example: 'general-inquiry' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Transform(trim)
  helpType: string;

  @ApiPropertyOptional({ example: 'I would like to know more about...' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  @Transform(trim)
  message?: string;

  @ApiPropertyOptional({
    enum: CONTACT_SOURCES,
    description: 'Self-reported capture source, not verified attribution.',
  })
  @IsOptional()
  @IsIn(CONTACT_SOURCES)
  source?: string;

  @ApiPropertyOptional({ enum: CONTACT_INTENTS })
  @IsOptional()
  @IsIn(CONTACT_INTENTS)
  intent?: string;

  @ApiPropertyOptional({ enum: CONTACT_TIMEFRAMES })
  @IsOptional()
  @IsIn(CONTACT_TIMEFRAMES)
  timeframe?: string;

  @ApiPropertyOptional({
    description:
      'Permission to respond and hand this enquiry to Diarch360; never implies marketing consent.',
  })
  @IsOptional()
  @IsBoolean()
  consentToContact?: boolean;

  @ApiPropertyOptional({
    description:
      'Client-generated UUID reused only for an identical capture retry.',
  })
  @IsOptional()
  @IsUUID('4')
  idempotencyKey?: string;
}
