import {
    IsArray,
    IsDateString,
    IsNotEmpty,
    IsOptional,
    IsString,
    MaxLength,
  } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
  
  export class CreateCampaignDto {
    @ApiProperty({
      description: 'The name of the campaign',
      example: 'hello_world',
      maxLength: 255,
    })
    @IsString()
    @IsNotEmpty()
    @MaxLength(255)
    name: string;
  
    @ApiProperty({
      description: 'Optional description of the campaign',
      example: 'Promotional campaign for summer products',
      maxLength: 500,
      required: false,
    })
    @IsOptional()
    @IsString()
    @MaxLength(500)
    description?: string;
  
    @ApiProperty({
      description: 'Name of the email template to use',
      example: 'hello_world',
      maxLength: 100,
      required: false,
    })
    @IsOptional()
    @IsString()
    @MaxLength(100)
    templateName?: string;
  
    @ApiProperty({
      description: 'Sender identifier for the campaign',
      example: 'marketgd24223',
      maxLength: 100,
      required: false,
    })

  
    @ApiProperty({
      description: 'Scheduled date and time for the campaign (ISO 8601 format)',
      example: '2024-06-15T10:00:00Z',
      required: false,
    })
    @IsOptional()
    @IsDateString()
    scheduledAt?: string;
  
    // @ApiProperty({
    //   description: 'Array of contact cuids to include in the campaign',
    //   example: ['cmdpse9uc0000ugkoe2gjl1hz', '987fcdeb-51a2-43d1-9f12-345678901234'],
    //   type: [String],
    //   isArray: true,
    // })
    // @IsArray()
    // @IsString({ each: true })
    // contactIds: string[];
  }
  