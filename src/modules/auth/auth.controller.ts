import { Body, Controller, Get, Post, Redirect } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from './decorators/public.decorator';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Get('login')
  @Redirect()
  @ApiOperation({ summary: 'Redirect to the WorkOS-hosted login page' })
  login() {
    return { url: this.authService.getAuthorizationUrl() };
  }

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Register a new account' })
  register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }
}
