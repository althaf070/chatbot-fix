import { IsBoolean, IsDate, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';

export class CreateHolidayDto {
  @ApiProperty({
    description: 'The date of the holiday (YYYY-MM-DD)',
    example: '2025-12-25',
    type: String,
  })
  @IsDate()
  @Type(() => Date)
  @Transform(({ value }) => {
    if (typeof value === 'string') {
      // Extract only the date part and set to start of day
      const date = new Date(value);
      date.setHours(0, 0, 0, 0); // Normalize to start of day
      return date;
    }
    return value;
  })
  holidayDate: Date;

  @ApiProperty({
    description: 'The name of the holiday',
    example: 'Christmas Day',
  })
  @IsString()
  name: string;

  @ApiPropertyOptional({
    description: 'Whether the holiday recurs annually',
    example: true,
    default: false,
  })
  @IsBoolean()
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  isRecurring?: boolean = false;

  @ApiPropertyOptional({
    description: 'Whether the holiday is active',
    example: true,
    default: true,
  })
  @IsBoolean()
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  isActive?: boolean = true;
}

export class UpdateHolidayDto {
  @ApiPropertyOptional({
    description: 'The date of the holiday (YYYY-MM-DD)',
    example: '2025-12-25',
    type: String,
  })
  @IsDate()
  @IsOptional()
  @Type(() => Date)
  @Transform(({ value }) => {
    if (typeof value === 'string') {
      const date = new Date(value);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    return value;
  })
  holidayDate?: Date;

  @ApiPropertyOptional({
    description: 'The name of the holiday',
    example: 'Christmas Day',
  })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiPropertyOptional({
    description: 'Whether the holiday recurs annually',
    example: true,
  })
  @IsBoolean()
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  isRecurring?: boolean;

  @ApiPropertyOptional({
    description: 'Whether the holiday is active',
    example: true,
  })
  @IsBoolean()
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  isActive?: boolean;
}