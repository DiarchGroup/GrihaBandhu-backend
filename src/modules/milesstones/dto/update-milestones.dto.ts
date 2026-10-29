import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateMilestonesDto } from './create-milestones.dto';

export class UpdateMilestonesDto extends PartialType(
  OmitType(CreateMilestonesDto, ['requestKey'] as const),
) {}
