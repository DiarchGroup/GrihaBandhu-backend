import { Module } from '@nestjs/common';
import { SiteLogsController } from './site-logs.controller';
import { SiteLogsService } from './site-logs.service';

@Module({
  controllers: [SiteLogsController],
  providers: [SiteLogsService],
})
export class SiteLogsModule {}
