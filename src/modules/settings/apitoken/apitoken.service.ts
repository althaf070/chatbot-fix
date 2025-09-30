import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { randomBytes } from 'crypto';
import { UpdateApitokenDto } from './dto/update-apitoken.dto';

@Injectable()
export class ApiTokenService {
  constructor(private readonly prisma: PrismaService) {}

  async create(name: string, description?: string) {
    // Check if name exists
    const existing = await this.prisma.apiToken.findUnique({ where: { name } });
    if (existing) throw new ConflictException('Token with this name already exists');

    const token = randomBytes(32).toString('hex'); // generate secure token

    return this.prisma.apiToken.create({
      data: { name, token, description },
    });
  }

  async findAll() {
    return this.prisma.apiToken.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    const token = await this.prisma.apiToken.findUnique({ 
      where: { id } 
    });
    if (!token) throw new NotFoundException(`Token with id ${id} not found`);
    return token;
  }

  async update(id: string, updateData: UpdateApitokenDto) {
    const token = await this.prisma.apiToken.findUnique({ 
      where: { id } 
    });
    if (!token) throw new NotFoundException(`Token with id ${id} not found`);

    return this.prisma.apiToken.update({
      where: { id },
      data: updateData,
    });
  }

async validateToken(token: string) {
  const apiToken = await this.prisma.apiToken.findUnique({
    where: { token },
  });

  if (!apiToken || !apiToken.isActive) return false;

  // Check if expired
  if (apiToken.expiresAt && apiToken.expiresAt < new Date()) {
    return false; // token expired
  }

  return true;
}


  async revoke(id: string) {
    const token = await this.prisma.apiToken.findUnique({ where: { id } });
    if (!token) throw new NotFoundException(`Token with id ${id} not found`);

    return this.prisma.apiToken.update({
      where: { id },
      data: { isActive: false },
    });
  }
}