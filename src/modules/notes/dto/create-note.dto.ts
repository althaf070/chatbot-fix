import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsBoolean, IsOptional } from 'class-validator';

export class CreateNoteDto {
  @ApiProperty({
    description: 'The content of the note',
    example: 'This is a sample note content',
  })
  @IsString()
  content: string;

  @ApiPropertyOptional({
    description: 'Whether the note is private or not',
    default: false,
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  isPrivate?: boolean;

  @ApiPropertyOptional({
    description: 'The ID of the task this note is associated with',
    example: 'clh1234567890abcdef',
  })
  @IsOptional()
  @IsString()
  taskId?: string;

  @ApiPropertyOptional({
    description: 'The ID of the leadid  this note is associated with',
    example: 'clh1234567890abcdef',
  })
  @IsOptional()
  @IsString()
  leadId?: string;
}
