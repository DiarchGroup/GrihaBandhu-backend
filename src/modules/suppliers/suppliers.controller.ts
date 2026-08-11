import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '../../common/constants/permissions';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireOrgPermission } from '../../common/decorators/org-permissions.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';
import { SuppliersService } from './suppliers.service';

@ApiTags('suppliers')
@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly suppliersService: SuppliersService) {}

  @Get()
  @ApiOperation({ summary: "List the caller's organization's suppliers" })
  findAll(@CurrentUser() currentUser?: AuthenticatedUser) {
    const organizationId = requireOrganizationId(currentUser);
    return this.suppliersService.findAll(organizationId);
  }

  @RequireOrgPermission(PERMISSIONS.MATERIAL_MANAGE)
  @Post()
  @ApiOperation({ summary: 'Create a supplier (Organization Admin)' })
  create(
    @Body() dto: CreateSupplierDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.suppliersService.create(dto, organizationId, currentUser?.id);
  }

  @Get(':supplierId')
  @ApiOperation({ summary: 'Get a supplier by id' })
  findOne(
    @Param('supplierId') supplierId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.suppliersService.findOne(supplierId, organizationId);
  }

  @RequireOrgPermission(PERMISSIONS.MATERIAL_MANAGE)
  @Patch(':supplierId')
  @ApiOperation({ summary: 'Update a supplier (Organization Admin)' })
  update(
    @Param('supplierId') supplierId: string,
    @Body() dto: UpdateSupplierDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.suppliersService.update(
      supplierId,
      organizationId,
      dto,
      currentUser?.id,
    );
  }

  @RequireOrgPermission(PERMISSIONS.MATERIAL_MANAGE)
  @Delete(':supplierId')
  @ApiOperation({ summary: 'Delete a supplier (Organization Admin)' })
  remove(
    @Param('supplierId') supplierId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.suppliersService.remove(
      supplierId,
      organizationId,
      currentUser?.id,
    );
  }
}
