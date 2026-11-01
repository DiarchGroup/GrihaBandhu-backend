import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { RequireOrgPermission } from '../../common/decorators/org-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import {
  DocumentsService,
  MAX_DOCUMENT_BYTES,
  type UploadedDocument,
} from './documents.service';
import {
  ListDocumentsDto,
  ReviewDocumentDto,
  UploadDocumentDto,
} from './dto/document.dto';
@ApiTags('documents')
@Controller('projects/:projectId/documents')
export class DocumentsController {
  constructor(private readonly service: DocumentsService) {}
  @Get()
  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @ApiOperation({
    summary:
      'List immutable document history; supply limit for cursor pagination and filters',
  })
  list(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListDocumentsDto,
  ) {
    return Object.values(query).some((value) => value !== undefined)
      ? this.service.listPage(projectId, resolveProjectAccessScope(user), query)
      : this.service.list(projectId, resolveProjectAccessScope(user));
  }
  @Post()
  @RequireProjectPermission(PERMISSIONS.PROJECT_EDIT)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1, fields: 3 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Upload a PDF/PNG/JPEG document or new version (idempotent)',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['title', 'requestKey', 'file'],
      properties: {
        title: { type: 'string' },
        requestKey: { type: 'string', format: 'uuid' },
        supersedesId: { type: 'string' },
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  upload(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UploadDocumentDto,
    @UploadedFile() file?: UploadedDocument,
  ) {
    return this.service.upload(
      projectId,
      resolveProjectAccessScope(user),
      dto,
      file,
      user.id,
    );
  }
  @Patch(':id/review')
  @RequireProjectPermission(PERMISSIONS.DOCUMENT_APPROVE)
  @ApiOperation({
    summary: 'Approve or reject a pending document version with feedback',
  })
  review(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ReviewDocumentDto,
  ) {
    return this.service.review(
      projectId,
      id,
      resolveProjectAccessScope(user),
      dto,
      user.id,
    );
  }
  @Get(':id/file')
  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: 'Download an authorized document attachment' })
  async file(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const file = await this.service.open(
      projectId,
      id,
      resolveProjectAccessScope(user),
    );
    return new StreamableFile(file.stream, {
      type: file.contentType,
      length: file.bytes,
      disposition: `attachment; filename="${file.filename}"`,
    });
  }
}
@ApiTags('documents')
@Controller('documents')
export class DocumentOverviewController {
  constructor(private readonly service: DocumentsService) {}
  @Get()
  @RequireOrgPermission(PERMISSIONS.PROJECT_CREATE)
  @ApiOperation({
    summary:
      "List document counts for the caller's own organization's projects",
  })
  overview(@CurrentUser() user: AuthenticatedUser) {
    return this.service.overview(requireOrganizationId(user));
  }
}
