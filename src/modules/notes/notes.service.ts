import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateNoteDto } from './dto/create-note.dto';
import { UpdateNoteDto } from './dto/update-note.dto';
import { Note } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';

interface NotesFilter {
  taskId?: string;
  leadId?: string;
  isPrivate?: boolean;
  search?: string;
}

@Injectable()
export class NotesService {
  constructor(private prisma: PrismaService) {}

  async create(createNoteDto: CreateNoteDto, userId:string): Promise<Note> {
    const { content, isPrivate = false, taskId, leadId } = createNoteDto;
    
    return this.prisma.note.create({
      data: {
        content,
        isPrivate,
        authorId:userId,
        taskId,
        leadId,
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        task: {
          select: {
            id: true,
            title: true,
          },
        },
      },
    });
  }

  async findAll(filters: NotesFilter | undefined, currentUserId: string): Promise<Note[]> {
    const where: any = {};

    // Apply basic filters
    if (filters?.taskId) {
      where.taskId = filters.taskId;
    }

    if (filters?.leadId) {
      where.leadId = filters.leadId;
    }

    // Privacy logic
    // - isPrivate === true  -> only the user's private notes
    // - isPrivate === false -> only public notes
    // - isPrivate undefined -> public notes OR user's private notes
    if (filters?.isPrivate === true) {
      where.isPrivate = true;
      where.authorId = currentUserId;
    } else if (filters?.isPrivate === false) {
      where.isPrivate = false;
    } else {
      where.OR = [
        { isPrivate: false },
        { AND: [{ isPrivate: true }, { authorId: currentUserId }] },
      ];
    }

    // Apply search filter
    if (filters?.search) {
      const searchOr = [
        {
          content: {
            contains: filters.search,
            mode: 'insensitive',
          },
        },
        {
          author: {
            name: {
              contains: filters.search,
              mode: 'insensitive',
            },
          },
        },
      ];

      if (where.OR) {
        // Combine privacy OR with search by wrapping into AND
        Object.assign(where, { AND: [{ OR: where.OR }, { OR: searchOr }] });
        delete where.OR;
      } else {
        where.OR = searchOr;
      }
    }

    return this.prisma.note.findMany({
      where,
      include: {
        author: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        task: {
          select: {
            id: true,
            title: true,
          },
        },
        lead: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async findOne(id: string): Promise<Note> {
    const note = await this.prisma.note.findUnique({
      where: { id },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        task: {
          select: {
            id: true,
            title: true,
          },
        },
      },
    });

    if (!note) {
      throw new NotFoundException(`Note with id ${id} not found`);
    }

    return note;
  }

  async update(id: string, updateNoteDto: UpdateNoteDto): Promise<Note> {
    try {
      return await this.prisma.note.update({
        where: { id },
        data: updateNoteDto,
        include: {
          author: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          task: {
            select: {
              id: true,
              title: true,
            },
          },
     
        },
      });
    } catch (e) {
      throw new NotFoundException(`Note with id ${id} not found`);
    }
  }

  async remove(id: string): Promise<Note> {
    try {
      return await this.prisma.note.delete({
        where: { id }
      });
    } catch (e) {
      throw new NotFoundException(`Note with id ${id} not found`);
    }
  }
}