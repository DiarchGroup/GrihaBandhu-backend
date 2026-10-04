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
import { PERMISSIONS } from 'src/common/constants/permissions';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequireOrgPermission } from 'src/common/decorators/org-permissions.decorator';
import type { AuthenticatedUser } from 'src/common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from 'src/common/utils/require-organization-id';
import { CreateBuildingProgressDto } from './dto/create-building-progress.dto';
import { UpdateBuildingProgressDto } from './dto/update-building-progress.dto';
import { BuildingProgressService } from './building-progress.service';


@ApiTags('building-progress')
@Controller('building-progress')
export class BuildingProgressController {
    constructor(private readonly buildingProgressService: BuildingProgressService,) {}

    @Get()
    @ApiOperation({ summary: "List the caller's organization's building progress updates"

    })
   findAll(@CurrentUser() currentUser?: AuthenticatedUser ) {
    const organizationId = requireOrganizationId(currentUser);

    return this.buildingProgressService.findAll(organizationId);
   }


   @RequireOrgPermission(PERMISSIONS.PROJECT_EDIT)
   @Post()
   @ApiOperation({
    summary:  'Create a building progress update (organization Admin)',
   })

   create(
    @Body() dto: CreateBuildingProgressDto,
    @CurrentUser() currentUser?: AuthenticatedUser,) {
        const organizationId = requireOrganizationId(currentUser);

        return this.buildingProgressService.create(dto, organizationId, currentUser?.id);
    }


    @Get('project/:projectId')
    @ApiOperation({
        summary: 'List building progress updates for a project',})
        findByProject(
            @Param('projectId') projectId: string,
            @CurrentUser() currentUser?: AuthenticatedUser,) {

                const organizationId = requireOrganizationId(currentUser);
                return this.buildingProgressService.findByProject(projectId, organizationId);
            }



            @Get(':progressId')
            @ApiOperation({ summary: 'Get a building progress by id',})
             findOne(
                @Param('progressId') progressId: string,
                @CurrentUser() currentUser?: AuthenticatedUser,){

                    const organizationId = requireOrganizationId(currentUser);

                    return this.buildingProgressService.findOne(progressId, organizationId);
                }


                @RequireOrgPermission(PERMISSIONS.PROJECT_EDIT)
                @Patch(':progressId')
                @ApiOperation({
                    summary: 'update a building progress update (Organization Admin)',
                })

                update(
                    @Param('progressId') progressId: string,
                    @Body() dto: UpdateBuildingProgressDto,
                    @CurrentUser() currentUser?: AuthenticatedUser,) {

                        const organizationId = requireOrganizationId(currentUser);
                        return this.buildingProgressService.update(
                            progressId,
                            organizationId,
                            dto,
                            currentUser?.id,);
                    }

    @RequireOrgPermission(PERMISSIONS.PROJECT_EDIT)
    @Delete(':progressId')
    @ApiOperation({
       summary: 'Delete a building progress update (Organization Admin)'})
    remove(
        @Param('progressId') progressId: string,
        @CurrentUser() currentUser?: AuthenticatedUser,){

            const organizationId = requireOrganizationId(currentUser);
       return this.buildingProgressService.remove(
        progressId,
        organizationId,
        currentUser?.id,);
}
}
