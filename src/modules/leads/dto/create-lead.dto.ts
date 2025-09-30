import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { LeadStatus } from '@prisma/client';

export class CreateLeadDto {
  @ApiProperty({ description: 'Name of the lead' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ description: 'Email address of the lead' })
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @ApiProperty({ description: 'Phone number of the lead' })
  @IsString()
  @IsNotEmpty()
  phoneNumber: string;

  @ApiProperty({
    description: 'Status of the lead',
    enum: ['NEW', 'CONTACTED', 'IN_CONVERSATION', 'INTERESTED', 'FOLLOW_UP', 'CONVERTED'],
    default: 'NEW',
  })
  @IsOptional()
  @IsEnum(LeadStatus)
  status?: LeadStatus;

  @ApiPropertyOptional({ description: 'Date when the lead was archived', type: String, format: 'date-time' })
  @IsOptional()
  archeivedAt?: Date | string;

  @ApiPropertyOptional({ description: 'Date when the lead was deleted', type: String, format: 'date-time' })
  @IsOptional()
  deletedAt?: Date | string;

  @ApiPropertyOptional({ description: 'Contact ID associated with the lead' })
  @IsOptional()
  @IsString()
  contactId?: string;

  @ApiPropertyOptional({ description: 'description of the lead' })
  @IsOptional()
  @IsString()
  description?: string;
  @ApiProperty({description:"Check if contact need to saved on contact table"})
  @IsBoolean()
  saveAsContact: boolean
}
