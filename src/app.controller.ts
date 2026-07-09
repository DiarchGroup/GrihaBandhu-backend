import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService } from './app.service';

@ApiTags('app')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('/health')
  @ApiOperation({ summary: 'Health check / hello world' })
  @ApiOkResponse({ type: Object })
  getHealth(): { status: string; message: string } {
    return this.appService.getHealth();
  }
}
