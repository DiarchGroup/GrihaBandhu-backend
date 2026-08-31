import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '../../common/constants/permissions';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireOrgPermission } from '../../common/decorators/org-permissions.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { AddMaterialRateDto } from './dto/add-material-rate.dto';
import { CreateMaterialDto } from './dto/create-material.dto';
import { UpdateMaterialDto } from './dto/update-material.dto';
import { MaterialsService } from './materials.service';

@ApiTags('materials')
@Controller('materials')
export class MaterialsController {
  constructor(private readonly materialsService: MaterialsService) {}

  @Get()
  @ApiOperation({
    summary:
      "List the caller's material catalog plus shared platform materials",
  })
  @ApiQuery({ name: 'category', required: false })
  findAll(
    @Query('category') category?: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    return this.materialsService.findAll(category, currentUser);
  }

  @RequireOrgPermission(PERMISSIONS.MATERIAL_MANAGE)
  @Post()
  @ApiOperation({
    summary: "Create a material in the caller's catalog (Organization Admin)",
  })
  create(
    @Body() dto: CreateMaterialDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.materialsService.create(dto, organizationId, currentUser?.id);
  }

  @Get(':materialId')
  @ApiOperation({ summary: 'Get a material by id' })
  findOne(
    @Param('materialId') materialId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    return this.materialsService.findOne(materialId, currentUser);
  }

  @RequireOrgPermission(PERMISSIONS.MATERIAL_MANAGE)
  @Patch(':materialId')
  @ApiOperation({ summary: 'Update a material (Organization Admin)' })
  update(
    @Param('materialId') materialId: string,
    @Body() dto: UpdateMaterialDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.materialsService.update(
      materialId,
      organizationId,
      dto,
      currentUser?.id,
    );
  }

  @RequireOrgPermission(PERMISSIONS.MATERIAL_MANAGE)
  @Delete(':materialId')
  @ApiOperation({ summary: 'Delete a material (Organization Admin)' })
  remove(
    @Param('materialId') materialId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.materialsService.remove(
      materialId,
      organizationId,
      currentUser?.id,
    );
  }

  @Get(':materialId/rates')
  @ApiOperation({ summary: "List a material's rate history" })
  listRates(
    @Param('materialId') materialId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.materialsService.listRates(materialId, organizationId);
  }

  @RequireOrgPermission(PERMISSIONS.MATERIAL_MANAGE)
  @Post(':materialId/rates')
  @ApiOperation({
    summary:
      'Record a new rate for a material, closing the prior rate history entry (Organization Admin)',
  })
  addRate(
    @Param('materialId') materialId: string,
    @Body() dto: AddMaterialRateDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.materialsService.addRate(
      materialId,
      organizationId,
      dto.rateInr,
      currentUser?.id,
    );
  }
}
