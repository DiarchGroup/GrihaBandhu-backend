import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Equals,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
export class ServicePackageContentDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  description: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(10000)
  scopeText: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MaxLength(5000)
  exclusionsText: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(10000)
  termsText: string;
  @ApiPropertyOptional({
    description:
      'Whole INR; omit/null for quote-only. Never initiates checkout.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  priceInr?: number | null;
}
export class CreateServicePackageDto extends ServicePackageContentDto {
  @ApiProperty() @IsUUID('4') requestKey: string;
  @ApiPropertyOptional({
    description: 'Latest published/archived version to supersede',
  })
  @IsOptional()
  @IsUUID('4')
  supersedesId?: string;
}
export class UpdateServicePackageDto extends ServicePackageContentDto {
  @ApiProperty() @IsInt() @Min(0) expectedRevision: number;
}
export class PublishServicePackageDto {
  @ApiProperty() @IsInt() @Min(0) expectedRevision: number;
  @ApiProperty({
    description:
      'Explicit operator attestation of approved scope, exclusions, pricing and terms',
  })
  @Equals(true)
  approvedForPublication: true;
  @ApiProperty({
    description:
      'Approval reference or human review evidence; not a legal signature',
  })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  approvalNote: string;
}
export class ArchiveServicePackageDto {
  @ApiProperty() @IsInt() @Min(0) expectedRevision: number;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  note: string;
}
export class ServicePackagePageDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') cursor?: string;
}
