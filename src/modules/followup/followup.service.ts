import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import {  FollowUp, Prisma } from '@prisma/client';
import { CreateFollowupDto } from './dto/create-followup.dto';
import { UpdateFollowupDto } from './dto/update-followup.dto';
import { PrismaService } from 'src/prisma/prisma.service';

@Injectable()
export class FollowupService {
  private readonly logger = new Logger(FollowupService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(createFollowupDto: CreateFollowupDto): Promise<FollowUp> {
    try {
      const followup = await this.prisma.followUp.create({
        data: {
          title: createFollowupDto.title,
          description: createFollowupDto.description ?? null,
          status: createFollowupDto.status ?? 'PENDING',
          dueDate: createFollowupDto.dueDate
            ? new Date(createFollowupDto.dueDate)
            : null,
          completedAt: createFollowupDto.completedAt
            ? new Date(createFollowupDto.completedAt)
            : null,
          type: createFollowupDto.type ?? 'GENERAL',
          assigneeId: createFollowupDto.assigneeId ?? null, // ✅ nullable
          leadId: createFollowupDto.leadId, // ✅ required in schema
        },
      });
  
      return followup;
    } catch (error) {
      this.logger.error('Error creating followup', error);
      throw error;
    }
  }
  

  async findAll(params: {
    page?: number;
    pageSize?: number;
    status?: string;
    assigneeId?: string;
    leadID?: string;
    search?: string;
    orderBy?: Prisma.FollowUpOrderByWithRelationInput;
  } = {}) {
    const {
      page = 1,
      pageSize = 20,
      status,
      assigneeId,
      leadID,
      search,
      orderBy = { dueDate: 'asc' },
    } = params;

    const where: Prisma.FollowUpWhereInput = {};

    if (status) where.status = status as any;
    if (assigneeId) where.assigneeId = assigneeId;
    if (leadID) where.leadId = leadID;
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [total, data] = await this.prisma.$transaction([
      this.prisma.followUp.count({ where }),
      this.prisma.followUp.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          assignee: true,
          lead: true,
        },
      }),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        pageSize,
        pageCount: Math.ceil(total / pageSize),
      },
    };
  }

  
  async findOne(id: string): Promise<FollowUp> {
    const followup = await this.prisma.followUp.findUnique({
      where: { id },
      include: {
        assignee: true,
      
      },
    });
    if (!followup) {
      throw new NotFoundException(`FollowUp with id ${id} not found`);
    }
    return followup;
  }


  async update(id: string, updateFollowupDto: UpdateFollowupDto): Promise<FollowUp> {
    try {
      const followup = await this.prisma.followUp.findUnique({ where: { id } });
      if (!followup) {
        throw new NotFoundException(`FollowUp with id ${id} not found`);
      }

      const updated = await this.prisma.followUp.update({
        where: { id },
        data: {
          title: updateFollowupDto.title,
          description: updateFollowupDto.description,
          status: updateFollowupDto.status,
          dueDate: updateFollowupDto.dueDate ? new Date(updateFollowupDto.dueDate) : undefined,
          completedAt: updateFollowupDto.completedAt ? new Date(updateFollowupDto.completedAt) : undefined,
          type: updateFollowupDto.type,
          assigneeId: updateFollowupDto.assigneeId,
          // contactId: updateFollowupDto.contactId,
        },
      });
      return updated;
    } catch (error) {
      this.logger.error(`Error updating followup ${id}`, error);
      throw error;
    }
  }


  async remove(id: string): Promise<{ deleted: boolean }> {
    try {
      const followup = await this.prisma.followUp.findUnique({ where: { id } });
      if (!followup) {
        throw new NotFoundException(`FollowUp with id ${id} not found`);
      }
      await this.prisma.followUp.delete({ where: { id } });
      return { deleted: true };
    } catch (error) {
      this.logger.error(`Error deleting followup ${id}`, error);
      throw error;
    }
  }
}
