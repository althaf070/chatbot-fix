import { ApiProperty } from '@nestjs/swagger';
import { Lead, Contact } from '@prisma/client';

export type LeadWithRelations = Lead & {
  contact?: Pick<Contact, 'id' | 'name' | 'phoneNumber'> | null;
  _count?: {
    Note?: number;
    FollowUp?: number;
  };
};

export class LeadsPaginatedResponse {
  @ApiProperty({ type: 'array', items: { type: 'object' } })
  data!: LeadWithRelations[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;
}


