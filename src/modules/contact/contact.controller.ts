import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequirePlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { Public } from '../auth/decorators/public.decorator';
import { ContactCrmSyncService } from './contact-crm-sync.service';
import { ContactService } from './contact.service';
import { CreateContactMessageDto } from './dto/create-contact-message.dto';

@ApiTags('contact')
@Controller('contact')
export class ContactController {
  constructor(
    private readonly contactService: ContactService,
    private readonly crmSync: ContactCrmSyncService,
  ) {}

  @Public()
  @Post()
  @ApiOperation({ summary: 'Submit a public contact form message' })
  create(@Body() dto: CreateContactMessageDto) {
    return this.contactService.create(dto);
  }

  @RequirePlatformAdmin()
  @Get()
  @ApiOperation({
    summary: 'Get paginated contact form messages for platform admin',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  findAll(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.contactService.findAll(page, limit, user);
  }

  @RequirePlatformAdmin()
  @Get('crm-status')
  @ApiOperation({
    summary:
      'Get CRM intake availability without exposing integration configuration',
  })
  crmStatus(@CurrentUser() user?: AuthenticatedUser) {
    return this.crmSync.status(user);
  }

  @RequirePlatformAdmin()
  @Get(':contactId/history')
  @ApiOperation({
    summary: 'Get a lead workflow history (platform admin only)',
  })
  history(
    @Param('contactId') id: string,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.contactService.history(id, user);
  }

  @RequirePlatformAdmin()
  @Post(':contactId/crm-sync')
  @ApiOperation({
    summary:
      'Explicitly retry one-way CRM intake; disabled until configured; sends no customer notification',
  })
  sync(
    @Param('contactId') id: string,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.crmSync.dispatch(id, user);
  }
}
