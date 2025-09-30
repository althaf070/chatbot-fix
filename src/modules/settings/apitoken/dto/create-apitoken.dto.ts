import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsOptional, IsBoolean, IsDateString } from 'class-validator';

export class CreateApitokenDto {
  @ApiProperty({
    description: 'The name of the API token',
    example: 'My API Token',
  })
  @IsString()
  name: string;

  @ApiProperty({
    description: 'The description of the API token',
    example: 'Token for accessing the WhatsApp API',
    required: false,
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({
    description: 'The expiration date of the API token',
    example: '2023-12-31T23:59:59Z',
    required: false,
  })
  @IsOptional()
  @IsDateString()
  expiresAt?: Date;

  @ApiProperty({
    description: 'Whether the API token is active',
    example: true,
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
