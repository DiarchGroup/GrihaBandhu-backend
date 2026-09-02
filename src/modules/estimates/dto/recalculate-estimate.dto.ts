import { PartialType } from '@nestjs/swagger';
import { GenerateEstimateFromPlannerDto } from './generate-estimate-from-planner.dto';

// Any supplied field replaces the saved confirmed input; omitted fields retain
// the previous value. The merged result is validated again by the estimator.
export class RecalculateEstimateDto extends PartialType(
  GenerateEstimateFromPlannerDto,
) {}
