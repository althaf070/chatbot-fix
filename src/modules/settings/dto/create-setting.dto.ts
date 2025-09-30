import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';
import { ReplyMode } from '@prisma/client';
import { ApiProperty } from '@nestjs/swagger';

export class CreateSettingDto {
  @ApiProperty({
    description: 'Default reply mode for the setting',
    enum: ReplyMode,
    required: false,
  })
  @IsEnum(ReplyMode)
  @IsOptional()
  defaultMode?: ReplyMode;

  @ApiProperty({
    description: 'Indicates if the setting is active',
    type: Boolean,
    required: false,
  })
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
  @ApiProperty({
    description: 'Indicates if the setting is active',
    type: Boolean,
    required: false,
  })
  @IsBoolean()
  @IsOptional()
  aiEnabled?: boolean;

  @ApiProperty({
    description: 'Timezone setting',
    type: String,
    required: false,
  })
  @IsString()
  @IsOptional()
  timezone?: string;
}
