import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { AccountErasureService } from './account-erasure.service';
import {
  CreateErasureRequestDto,
  ErasureRevisionDto,
  ListErasureRequestsDto,
  ListPrivacyErasureRequestsDto,
  ReviewErasureRequestDto,
} from './erasure-request.dto';
@ApiTags('account-erasure-requests')
@Controller('account/erasure-requests')
export class AccountErasureController {
  constructor(private readonly requests: AccountErasureService) {}
  @Header('Cache-Control', 'private, no-store')
  @Get()
  @ApiOperation({
    summary: 'List the caller’s erasure requests; no records are deleted',
  })
  own(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListErasureRequestsDto,
  ) {
    return this.requests.own(user.id, query.before);
  }
  @Header('Cache-Control', 'private, no-store')
  @Post()
  @ApiOperation({
    summary:
      'Persist an idempotent request for erasure review; execution is unsupported',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateErasureRequestDto,
  ) {
    return this.requests.create(user.id, dto);
  }
  @Header('Cache-Control', 'private, no-store')
  @Post(':id/withdraw')
  @ApiOperation({
    summary: 'Withdraw the caller’s active request with its current revision',
  })
  withdraw(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: ErasureRevisionDto,
  ) {
    return this.requests.withdraw(user.id, id, dto);
  }
}
@ApiTags('privacy-erasure-triage')
@RequirePlatformAdmin()
@Controller('privacy/erasure-requests')
export class PrivacyErasureController {
  constructor(private readonly requests: AccountErasureService) {}
  @Header('Cache-Control', 'private, no-store')
  @Get()
  @ApiOperation({
    summary:
      'Platform-only erasure-request triage queue with minimal account identity',
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListPrivacyErasureRequestsDto,
  ) {
    return this.requests.list(user, query);
  }
  @Header('Cache-Control', 'private, no-store')
  @Post(':id/review')
  @ApiOperation({
    summary:
      'Record internal review or pending-policy status; no erasure is executed',
  })
  review(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: ReviewErasureRequestDto,
  ) {
    return this.requests.review(user, id, dto);
  }
}
