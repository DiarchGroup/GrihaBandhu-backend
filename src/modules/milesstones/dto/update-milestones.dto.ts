
import { PartialType } from '@nestjs/swagger';
import { CreateMilestonesDto } from './create-milestones.dto';

export class UpdateMilestonesDto extends PartialType(CreateMilestonesDto) {}
