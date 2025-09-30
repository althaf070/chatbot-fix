import { Controller, Post, Body, Get, Patch, Param} from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import { Public } from 'src/common/decoraters/public.decorater';

@Public()
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }
  @Get('list')
  async getAllUsers() {
    return this.authService.getAllUsers()
  }
  @Patch(':id')
  async deleteUser(@Param('id') id:string) {
    return this.authService.deleteuser(id)
  }
}
