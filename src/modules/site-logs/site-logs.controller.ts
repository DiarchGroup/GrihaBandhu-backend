import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { CreateSiteLogDto } from './dto/create-site-log.dto';
import { ListSiteLogsDto } from './dto/list-site-logs.dto';
import {
  MAX_PHOTO_BYTES,
  MAX_PHOTOS,
  SiteLogsService,
} from './site-logs.service';
import type { UploadedPhoto } from './site-logs.service';

@ApiTags('site-logs')
@Controller('projects/:projectId/site-logs')
export class SiteLogsController {
  constructor(private readonly siteLogsService: SiteLogsService) {}

  @RequireProjectPermission(PERMISSIONS.LOG_CREATE)
  @Post()
  // Memory storage (multer's default): the service needs the bytes to sniff
  // the image type before anything is written. The limits cap that memory.
  @UseInterceptors(
    FilesInterceptor('photos', MAX_PHOTOS, {
      limits: { fileSize: MAX_PHOTO_BYTES, files: MAX_PHOTOS },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Post a daily site log with optional photos' })
  create(
    @Param('projectId') projectId: string,
    @Body() dto: CreateSiteLogDto,
    @UploadedFiles() photos: UploadedPhoto[] | undefined,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.siteLogsService.create(
      projectId,
      scope,
      dto,
      photos ?? [],
      currentUser.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @Get()
  @ApiOperation({ summary: "List a project's site logs, newest first" })
  list(
    @Param('projectId') projectId: string,
    @Query() query: ListSiteLogsDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.siteLogsService.list(projectId, scope, query);
  }

  // Keys are random and a photo's bytes never change, so this caches
  // indefinitely; `private` + Vary keep shared proxies out of it.
  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @Get('photos/:key')
  @Header('Cache-Control', 'private, max-age=31536000, immutable')
  @Header('Vary', 'Cookie')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: 'Download a site log photo' })
  @ApiResponse({
    status: 404,
    description:
      'Unknown key, or a photo belonging to another project — both answer 404.',
  })
  async getPhoto(
    @Param('projectId') projectId: string,
    @Param('key') key: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ): Promise<StreamableFile> {
    const scope = resolveProjectAccessScope(currentUser);
    const file = await this.siteLogsService.openPhoto(projectId, key, scope);
    return new StreamableFile(file.stream, {
      type: file.contentType,
      disposition: `inline; filename="${key}"`,
    });
  }
}
