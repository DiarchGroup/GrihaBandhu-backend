import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { AuthCallbackController } from './auth-callback.controller';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthGuard } from './guards/auth.guard';

@Module({
  imports: [UsersModule],
  controllers: [AuthController, AuthCallbackController],
  providers: [AuthService, AuthGuard],
  exports: [AuthService, AuthGuard],
})
export class AuthModule {}
