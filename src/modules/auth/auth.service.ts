import { Injectable, NotImplementedException } from '@nestjs/common';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

@Injectable()
export class AuthService {
  // TODO: implement real authentication (hashing, JWT issuance, etc.)
  login(loginDto: LoginDto) {
    throw new NotImplementedException('Login is not implemented yet');
  }

  register(registerDto: RegisterDto) {
    throw new NotImplementedException('Register is not implemented yet');
  }
}
