import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator';

@ApiTags('health')
@Controller('health')
export class HealthController {
  @Public()
  @SkipThrottle()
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
