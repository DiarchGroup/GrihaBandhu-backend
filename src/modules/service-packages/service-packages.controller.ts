import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { Public } from '../auth/decorators/public.decorator';
import { ServicePackagesService } from './service-packages.service';
import {
  ArchiveServicePackageDto,
  CreateServicePackageDto,
  PublishServicePackageDto,
  ServicePackagePageDto,
  UpdateServicePackageDto,
} from './dto/service-package.dto';
@ApiTags('service-packages')
@Controller('service-packages')
export class ServicePackagesController {
  constructor(private readonly service: ServicePackagesService) {}
  @Public()
  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'List only currently published package versions; never checkout or reserve a service',
  })
  published(@Query() page: ServicePackagePageDto) {
    return this.service.published(page.cursor);
  }
  @RequirePlatformAdmin()
  @Get('drafts')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'List operator-only draft and historical package versions',
  })
  drafts(
    @CurrentUser() user: AuthenticatedUser,
    @Query() page: ServicePackagePageDto,
  ) {
    return this.service.drafts(user, page.cursor);
  }
  @RequirePlatformAdmin()
  @Post('drafts')
  @ApiOperation({
    summary: 'Create an idempotent private package draft or new version',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateServicePackageDto,
  ) {
    return this.service.create(user, dto);
  }
  @RequirePlatformAdmin()
  @Patch('drafts/:id')
  @ApiOperation({
    summary: 'Edit a private draft with optimistic revision checking',
  })
  edit(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateServicePackageDto,
  ) {
    return this.service.edit(id, user, dto);
  }
  @RequirePlatformAdmin()
  @Post('drafts/:id/publish')
  @ApiOperation({
    summary:
      'Explicitly publish operator-approved content; does not charge or send messages',
  })
  publish(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PublishServicePackageDto,
  ) {
    return this.service.publish(id, user, dto);
  }
  @RequirePlatformAdmin()
  @Post('drafts/:id/archive')
  @ApiOperation({
    summary: 'Archive a version without deleting its content or audit trail',
  })
  archive(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ArchiveServicePackageDto,
  ) {
    return this.service.archive(id, user, dto);
  }
}
