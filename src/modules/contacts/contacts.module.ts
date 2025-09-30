import { Module } from '@nestjs/common';
import { ContactsService } from './contacts.service';
import { ContactsController } from './contacts.controller';
import { ImportGateway } from './contact.gateway';

@Module({
  controllers: [ContactsController],
  providers: [ContactsService,ImportGateway],
})
export class ContactsModule {}
