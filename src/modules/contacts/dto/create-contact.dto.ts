import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, IsEmail, MaxLength, IsArray, ArrayMaxSize, ArrayMinSize } from 'class-validator';
import { Transform, Type } from 'class-transformer';

export class CreateContactDto {
  @ApiProperty({
    description: 'The name of the contact',
    example: 'John Doe',
    required: false,
    maxLength: 100
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(100)
  @Transform(({ value }) => (value === '' ? undefined : value))
  email?: string;
  

  @ApiProperty({
    description: 'The phone number of the contact',
    example: '+1234567890',
    required: true,
    maxLength: 20
  })
  @IsString()
  @MaxLength(20)
  phoneNumber: string;

}
