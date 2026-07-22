import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { OrganizationsService } from '../organizations/organizations.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { ProjectRoleResolver } from '../../infrastructure/authorization/project-role-resolver.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { ProjectsService } from './projects.service';

@ApiTags('projects')
@Controller('projects')
export class ProjectsController {
  constructor(
    private readonly projectsService: ProjectsService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly organizationsService: OrganizationsService,
    private readonly projectRoleResolver: ProjectRoleResolver,
  ) {}

  // Platform-admin-only for now: they aren't scoped to one organization, so
  // they must name the target org explicitly. Organization Admin creation
  // (deriving organizationId from the session instead) is a later phase.
  @RequirePlatformAdmin()
  @Post()
  @ApiOperation({
    summary: 'Create a project for a given organization (platform admin only)',
  })
  async create(
    @Body() dto: CreateProjectDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    if (!dto.organizationId) {
      throw new BadRequestException('organizationId is required');
    }
    const organization = await this.organizationsService.findById(
      dto.organizationId,
    );
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }
    return this.projectsService.create(dto, organization.id, currentUser?.id);
  }

  @Get()
  @ApiOperation({ summary: "List projects in the caller's organization" })
  findAll(@CurrentUser() currentUser?: AuthenticatedUser) {
    const organizationId = requireOrganizationId(currentUser);
    return this.projectsService.findAllForOrganization(organizationId);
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
    summary: "Get the caller's role(s) and permissions on a project",
  })
  async getMyRole(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const [roles, permissions] = await Promise.all([
      this.projectRoleResolver.resolveRoles(currentUser!.id, projectId),
      this.projectRoleResolver.resolvePermissions(currentUser!.id, projectId),
    ]);
    return { roles, permissions };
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
