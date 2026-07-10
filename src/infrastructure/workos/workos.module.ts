import { Global, Module } from '@nestjs/common';
import { WorkosService } from './workos.service';

@Global()
@Module({
  providers: [WorkosService],
  exports: [WorkosService],
})
export class WorkosModule {}
