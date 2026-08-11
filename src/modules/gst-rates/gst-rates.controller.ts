import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { CreateGstRateDto } from './dto/create-gst-rate.dto';
import { GstRatesService } from './gst-rates.service';

// Read is open to any authenticated caller (materials/estimate calculation
// needs to resolve an applicable rate); writes are platform-admin only
// because an HSN/SAC rate is shared national tax data, not a single
// organization's to change — see the schema comment on gst_rates.
@ApiTags('gst-rates')
@Controller('gst-rates')
export class GstRatesController {
  constructor(private readonly gstRatesService: GstRatesService) {}

  @Get()
  @ApiOperation({
    summary: 'List GST rates, optionally filtered by HSN/SAC code',
  })
  @ApiQuery({ name: 'hsnSacCode', required: false })
  findAll(@Query('hsnSacCode') hsnSacCode?: string) {
    return this.gstRatesService.findAll(hsnSacCode);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a GST rate by id' })
  findOne(@Param('id') id: string) {
    return this.gstRatesService.findOne(id);
  }

  @RequirePlatformAdmin()
  @Post()
  @ApiOperation({
    summary:
      'Record a new GST rate for an HSN/SAC code, closing the prior entry (platform admin only)',
  })
  create(
    @Body() dto: CreateGstRateDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    return this.gstRatesService.create(dto, currentUser?.id);
  }
}
