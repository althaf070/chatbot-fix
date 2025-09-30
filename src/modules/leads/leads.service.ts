import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { QueryLeadsDto } from './dto/query-leads.dto';
import { LeadsPaginatedResponse, LeadWithRelations } from './dto/lead-response.dto';
import { CreateLeadDto } from './dto/create-lead.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';
import { PrismaService } from 'src/prisma/prisma.service';

@Injectable()
export class LeadsService {
  constructor(private prisma: PrismaService) {}

  async create(createLeadDto: CreateLeadDto) {
   const {name,phoneNumber,email,description,saveAsContact,status}= createLeadDto
    if (!phoneNumber) {
      throw new Error('phoneNumber is required to create a lead');
    }

    const contact = await this.prisma.contact.findUnique({
      where: { phoneNumber: phoneNumber }
    });

    if (!contact && saveAsContact) {
     await this.prisma.contact.create({
      data:{
        name,
        phoneNumber,
        email,
        isLead:true,
       
      }
     })
    }

    await this.prisma.contact.update({
      where: { phoneNumber: createLeadDto.phoneNumber },
      data: { isLead: true }
    });

   
    return await this.prisma.lead.create({
      data: {
        name:name,
        phoneNumber,
        email,
        description,
        status:status || "NEW",
        
      }
    });
  }

  async findAll(queryDto?: QueryLeadsDto): Promise<LeadsPaginatedResponse> {
    const {
      page = 1,
      limit = 20,
      search,
      status,
      isArchived,
      isDeleted,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      includeContact = false,
      includeNotesCount = false,
      includeFollowUpsCount = false,
    } = queryDto || {};

    const where: Prisma.LeadWhereInput = {};

    if (isDeleted !== undefined) {
      where.deletedAt = isDeleted ? { not: null } : null;
    } else {
      // default behavior: only non-deleted
      where.deletedAt = null;
    }

    if (isArchived !== undefined) {
      where.archeivedAt = isArchived ? { not: null } : null;
    } else {
      // default behavior: only non-archived
      where.archeivedAt = null;
    }

    if (status) {
      where.status = status;
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phoneNumber: { contains: search, mode: 'insensitive' } },
        { contact: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const include: Prisma.LeadInclude = {};
    if (includeContact) {
      include.contact = {
        select: { id: true, name: true, phoneNumber: true },
      } as any;
    }
    if (includeNotesCount || includeFollowUpsCount) {
      include._count = {
        select: {
          ...(includeNotesCount ? { Note: true } : {}),
          ...(includeFollowUpsCount ? { FollowUp: true } : {}),
        },
      } as any;
    }

    const validSortFields = [
      'createdAt',
      'updatedAt',
      'name',
      'status',
    ];
    const orderBy: Prisma.LeadOrderByWithRelationInput[] = [];
    if (validSortFields.includes(sortBy)) {
      orderBy.push({ [sortBy]: sortOrder } as any);
    } else {
      orderBy.push({ createdAt: 'desc' });
    }
    if (sortBy !== 'createdAt') {
      orderBy.push({ createdAt: 'desc' });
    }

    const skip = (page - 1) * limit;
    const take = limit;

    const [leads, total] = await Promise.all([
      this.prisma.lead.findMany({ where, include, orderBy, skip, take }),
      this.prisma.lead.count({ where }),
    ]);

    return {
      data: leads as LeadWithRelations[],
      total,
      page,
      limit,
    };
  }

  async findOne(id: string) {
    const lead = await this.prisma.lead.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            Note: true,
            FollowUp: true,
          },
        },
      },
    });
    if (!lead) {
      throw new NotFoundException('No lead found with this id');
    }
    return lead;
  }

  async update(id: string, updateLeadDto: UpdateLeadDto) {
    await this.findOne(id);

    const data: any = {
      ...updateLeadDto,
      ...(updateLeadDto.status === "ARCHIVED" && { archivedAt: new Date() }),
    };
  
    return this.prisma.lead.update({
      where: { id },
      data,
    });
  }
  

  async remove(id: string) {
    await this.findOne(id);
    return await this.prisma.lead.update({
      where: { id },
      data: {
        deletedAt: new Date()
      }
    });
  }
}
