import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';

@Injectable()
export class LabelService {
  constructor(private readonly prisma: PrismaService) {}

  async create(name: string) {
  
    const existingLabel = await this.prisma.label.findUnique({
      where: { name },
    });
    if (existingLabel) {
      throw new BadRequestException(`Label with name '${name}' already exists`);
    }

    return this.prisma.label.create({
      data: { name },
    });
  }

  async findAll() {
    return this.prisma.label.findMany();
  }

  async findOne(id: string) {
    const label = await this.prisma.label.findUnique({
      where: { id },
    });
    if (!label) {
      throw new NotFoundException(`Label with id '${id}' not found`);
    }
    return label;
  }

  async update(id: string, name: string) {
    // Check if label exists
    const label = await this.prisma.label.findUnique({
      where: { id },
    });
    if (!label) {
      throw new NotFoundException(`Label with id '${id}' not found`);
    }
    // Check for name conflict
    if (name && name !== label.name) {
      const existingLabel = await this.prisma.label.findUnique({
        where: { name },
      });
      if (existingLabel) {
        throw new BadRequestException(`Label with name '${name}' already exists`);
      }
    }
    return this.prisma.label.update({
      where: { id },
      data: { name },
    });
  }

  async remove(id: string) {
    // Check if label exists
    const label = await this.prisma.label.findUnique({
      where: { id },
    });
    if (!label) {
      throw new NotFoundException(`Label with id '${id}' not found`);
    }
    return this.prisma.label.delete({
      where: { id },
    });
  }
}
