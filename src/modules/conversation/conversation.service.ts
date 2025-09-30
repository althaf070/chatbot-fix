import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';

@Injectable()
export class ConversationService {
  constructor(private readonly prisma: PrismaService) {}

  async listConversations(
    search?: string,
    cursor?: string,
    limit: number = 10,
    onlyUnread?: boolean // pass this flag to filter only conversations with unread messages
  ) {
    let where: any = {};

    // Search filter
    if (search && search.trim()) {
      where = {
        OR: [
          { contact: { name: { contains: search, mode: 'insensitive' } } },
          { contact: { phoneNumber: { contains: search, mode: 'insensitive' } } },
          { lastMessage: { contains: search, mode: 'insensitive' } },
        ],
      };
    }

    if (onlyUnread) {
      where = {
        ...where,
        unreadCount: { gt: 0 },
      };
    }

   
    const conversations = await this.prisma.conversation.findMany({
      where,
      include: {
        contact: { select: { name: true, phoneNumber: true } },
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          select: { status: true, messageType: true, content: true }
        },
      },
      orderBy: { updatedAt: 'desc' },
      ...(cursor
        ? {
            cursor: { id: cursor },
            skip: 1,
          }
        : {}),
      take: limit + 1,
    });

    let nextCursor: string | null = null;
    let data = conversations;
    if (conversations.length > limit) {
      data = conversations.slice(0, limit);
      nextCursor = data[data.length - 1].id;  
    }
  
    const total = await this.prisma.conversation.count({ where });
    return { data, total, nextCursor };
  }
  async getConversation(id: string, cursor?: string, limit: number = 1000) {
    // Validate limit to prevent excessive queries
    const take = Math.min(limit, 50);
    
    const conv = await this.prisma.conversation.findUnique({
      where: { id },
      include: {
        contact: true,
        messages: {
          orderBy: { createdAt: 'desc' }, // Get newest first for reverse infinite scroll
          take: take + 1, // Get one extra to check if there are more
          ...(cursor && {
            cursor: {
              id: cursor,
            },
          }),
          skip: cursor ? 1 : 0, // Skip the cursor itself
        },
      },
    });
    
    if (!conv) throw new NotFoundException('Conversation not found');
    
    // Check if there are more messages
    const hasMore = conv.messages.length > take;
    
    // Remove the extra message if it exists
    let messages = conv.messages;
    if (hasMore) {
      messages = messages.slice(0, take);
    }
    
    // Reverse to show oldest first (for proper chat display)
    messages = messages.reverse();
    
    return {
      ...conv,
      messages,
      hasMore,
      nextCursor: hasMore ? messages[0]?.id : null, // Use the oldest message as cursor
    };
  }
}
