import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('health')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({ summary: 'Health check' })
  @ApiOkResponse({ type: Object })
  getHealth(): { status: string; message: string } {
    return {
      status: 'ok',
      message: 'Grihabandhu backend is running successfully.',
    };
  }
}
