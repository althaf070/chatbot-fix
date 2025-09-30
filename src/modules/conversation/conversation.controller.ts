import { Controller, Get, Param, Query } from '@nestjs/common';
import { ConversationService } from './conversation.service';
import { ApiTags, ApiOperation, ApiResponse, ApiQuery, ApiParam } from '@nestjs/swagger';
import { AuthProtected } from 'src/common/decoraters/auth-protected.decorater';

@ApiTags('Conversations')
@Controller('conversations')
@AuthProtected()
export class ConversationController {
  constructor(private readonly convService: ConversationService) {}

  @Get()
  @ApiOperation({ summary: 'List all conversations' })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'onlyRead', required: false, type: Boolean })
  @ApiResponse({ status: 200, description: 'Paged list of conversations.' })
  list(
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: number,
    @Query('search') search?: string,
    @Query('onlyRead') onlyRead?: boolean
  ) {
    return this.convService.listConversations(search, cursor, limit, onlyRead);
  }


  @Get(':id')
  @ApiOperation({ summary: 'Get a single conversation by ID' })
  @ApiParam({ name: 'id', type: String })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Conversation with messages.' })
  getOne(
    @Param('id') id: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: number
  ) {
    return this.convService.getConversation(id, cursor, limit);
  }
}
