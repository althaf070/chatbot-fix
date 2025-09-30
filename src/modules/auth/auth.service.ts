import {
  BadRequestException,
  Injectable,
  UnauthorizedException
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from 'src/prisma/prisma.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import { User, UserRole } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';

interface JwtPayload {
  sub: string;
  email: string;
}

@Injectable()
export class AuthService {
  private readonly jwtSecret: string | undefined;
  private readonly jwtExpiresIn: string | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService
  ) {
    this.jwtSecret = this.config.get<string>('jwt.secret');
    this.jwtExpiresIn = this.config.get<string>('jwt.expiresIn');
  }

  async register(
    registerDto: RegisterDto
  ): Promise<{ message: string; user: Partial<User> }> {
    const { email, password, name,role } = registerDto;

    if (!password || typeof password !== 'string') {
      throw new BadRequestException(
        'Password must be provided and must be a string.'
      );
    }

    if (!email || typeof email !== 'string') {
      throw new BadRequestException(
        'Email must be provided and must be a string.'
      );
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await this.prisma.user.findUnique({
      where: { email: normalizedEmail }
    });
    if (existingUser) {
      throw new BadRequestException('Email is already in use.');
    }

    const saltRounds = Number(process.env.BCRYPT_SALT || 10);
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    const user = await this.prisma.user.create({
      data: {
        email: normalizedEmail,
        password: hashedPassword,
        name,
        role: role as UserRole
      },
      select: {
        id: true,
        email: true,
        name: true,
      }
    });

    return {
      message: `User with email ${normalizedEmail} registered successfully.`,
      user
    };
  }

  async validateUser(email: string, password: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { email,deletedAt:null } });
    if (!user || !user.password) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    return user;
  }

  async login(
    loginDto: LoginDto
  ): Promise<{ accessToken: string; user: Partial<User> }> {
    const { email, password } = loginDto;
    const user = await this.validateUser(email, password);

    if (!this.jwtSecret || !this.jwtExpiresIn) {
      throw new UnauthorizedException('JWT configuration is missing');
    }

    const payload: JwtPayload = { sub: user.id, email: user.email };

    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.jwtSecret,
      expiresIn: this.jwtExpiresIn
    });

    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
       role: user.role
      }
    };
  }

  async verifyToken(token: string): Promise<JwtPayload> {
    console.log('Verifying token:', token.substring(0, 20) + '...');
    console.log(
      'Using JWT secret:',
      this.jwtSecret ? '***configured***' : 'NOT CONFIGURED'
    );

    try {
      // Check if JWT secret is configured
      if (!this.jwtSecret) {
        console.error('JWT_SECRET is not configured');
        throw new UnauthorizedException('JWT configuration error');
      }

      const payload = await this.jwt.verifyAsync<JwtPayload>(token, {
        secret: this.jwtSecret
      });

      console.log('Token verified successfully for user:', payload.email);
      return payload;
    } catch (error) {
      console.error('Token verification error:', error.name, error.message);
      console.error('Token being verified:', token.substring(0, 50) + '...');
      throw new UnauthorizedException('Invalid or expired token');
    }
  }
  async verifyUser(id: string): Promise<User | null> {
    return this.prisma.user.findFirst({
      where: { id, deletedAt:null }
    });
  }

  async getAllUsers (){
    return this.prisma.user.findMany({omit:{password:true},where:{deletedAt:null}})
  }
  async deleteuser (userId:string) {
  const user = await this.prisma.user.update({
      where:{id:userId},
      data:{
        deletedAt:new Date()
      }
    })
    return {
      message: `User ${user.name} deleted successfully`
    }
  }
}
