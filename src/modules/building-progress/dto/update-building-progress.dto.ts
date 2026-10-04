import { PartialType } from "@nestjs/swagger";
import { CreateBuildingProgressDto } from "./create-building-progress.dto";

export class UpdateBuildingProgressDto extends PartialType(
    CreateBuildingProgressDto,
) {}
