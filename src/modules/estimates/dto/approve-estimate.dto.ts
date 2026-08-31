import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class ApproveEstimateDto {
  // Spec 4.3 row 6: "may optionally create payment milestones." Defaults
  // to false — approval never silently creates a milestone unless asked.
  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  createPaymentMilestones?: boolean;
}
