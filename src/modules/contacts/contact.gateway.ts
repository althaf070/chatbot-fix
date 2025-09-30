import { SubscribeMessage, MessageBody, ConnectedSocket, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({ namespace: '/import', cors: "*" })
export class ImportGateway {
  @WebSocketServer()
  server: Server;

  @SubscribeMessage('join-import')
  handleJoin(@MessageBody() importId: string, @ConnectedSocket() client: Socket) {
    client.join(importId);
    client.emit('joined', { importId });
  }

  sendProgress(importId: string, data: any) {
    this.server.to(importId).emit('import-progress', data);
  }
}
