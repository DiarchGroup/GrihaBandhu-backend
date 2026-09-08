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
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireOrgPermission } from '../../common/decorators/org-permissions.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { EffectiveAccessResolver } from '../../infrastructure/authorization/effective-access-resolver.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { ProjectsService } from './projects.service';

@ApiTags('projects')
@Controller('projects')
export class ProjectsController {
  constructor(
    private readonly projectsService: ProjectsService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly effectiveAccessResolver: EffectiveAccessResolver,
  ) {}

  @RequireOrgPermission(PERMISSIONS.PROJECT_CREATE)
  @Post()
  @ApiOperation({
    summary:
      "Create a project in the caller's organization (Organization Admin)",
  })
  create(
    @Body() dto: CreateProjectDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.projectsService.create(dto, organizationId, currentUser?.id);
  }

  @RequireOrgPermission(PERMISSIONS.PROJECT_CREATE)
  @Get()
  @ApiOperation({
    summary: "List projects in the caller's organization (Organization Admin)",
  })
  findAll(@CurrentUser() currentUser?: AuthenticatedUser) {
    const organizationId = requireOrganizationId(currentUser);
    return this.projectsService.findAllForOrganization(organizationId);
  }

  @Get('manageable')
  @ApiOperation({
    summary: 'List the projects the caller is authorized to manage members for',
  })
  findManageable(@CurrentUser() currentUser?: AuthenticatedUser) {
    return this.projectsService.findManageableForUser(currentUser!);
  }

  @Get('mine')
  @ApiOperation({
    summary:
      "List the caller's own projects (no organization permission required — this is how a caller with no organization yet finds out they have no project)",
  })
  findMine(@CurrentUser() currentUser?: AuthenticatedUser) {
    return this.projectsService.findMineForUser(currentUser!.id);
  }

  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @Get(':projectId')
  @ApiOperation({ summary: 'Get a project by id' })
  findOne(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.projectAccessResolver.getAccessibleProject(projectId, scope);
  }

  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @Get(':projectId/me')
  @ApiOperation({
    summary: "Get the caller's effective identity and access on a project",
  })
  async getMyRole(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    return this.effectiveAccessResolver.getEffectiveAccess(
      currentUser!,
      projectId,
    );
  }

  @RequireOrgPermission(PERMISSIONS.PROJECT_CREATE)
  @Post(':projectId/convert-to-regular')
  @ApiOperation({ summary: 'Convert a DEMO project to a REGULAR project' })
  convertToRegular(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.projectsService.convertDemoToRegular(
      projectId,
      organizationId,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.PROJECT_EDIT)
  @Patch(':projectId')
  @ApiOperation({ summary: 'Update a project' })
  update(
    @Param('projectId') projectId: string,
    @Body() dto: UpdateProjectDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.projectsService.update(projectId, scope, dto, currentUser?.id);
  }

  @RequireProjectPermission(PERMISSIONS.PROJECT_DELETE)
  @Delete(':projectId')
  @ApiOperation({ summary: 'Delete a project' })
  remove(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.projectsService.remove(projectId, scope, currentUser?.id);
  }
}
