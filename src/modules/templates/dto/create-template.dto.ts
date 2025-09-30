import { IsString, IsOptional, IsArray, IsIn, IsEnum, ValidateIf, ValidateNested, Matches, Validate } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { HeaderTypeEnum } from '@prisma/client';
import { ValidatorConstraint, ValidatorConstraintInterface, ValidationArguments } from 'class-validator';

@ValidatorConstraint({ name: 'sequentialVariables', async: false })
class SequentialVariablesValidator implements ValidatorConstraintInterface {
  validate(text: string, args: ValidationArguments) {
    if (!text) return true;
    const matches = text.match(/{{(\d+)}}/g) || [];
    const numbers = matches.map(m => parseInt(m.replace(/{{(\d+)}}/, '$1')));
    if (numbers.length === 0) return true;
    const max = Math.max(...numbers);
    if (max > 3) return false; // Enforce maximum of 3 variables
    const expected = Array.from({ length: max }, (_, i) => i + 1);
    return numbers.sort((a, b) => a - b).every((n, i) => n === expected[i]);
  }

  defaultMessage(args: ValidationArguments) {
    return 'Variables must be sequential starting from {{1}} and up to a maximum of {{3}} (e.g., {{1}}, {{2}}, {{3}}).';
  }
}

class ButtonDto {
  @ApiProperty({
    description: 'Type of the button',
    example: 'QUICK_REPLY',
    enum: ['QUICK_REPLY', 'PHONE_NUMBER', 'URL', 'FLOW'],
  })
  @IsEnum(['QUICK_REPLY', 'PHONE_NUMBER', 'URL', 'FLOW'])
  type: string;

  @ApiProperty({
    description: 'Text displayed on the button',
    example: 'Confirm',
  })
  @IsString()
  text: string;

  @ApiProperty({
    description: 'Phone number for PHONE_NUMBER button type',
    example: '+1234567890',
    required: false,
  })
  @ValidateIf(o => o.type === 'PHONE_NUMBER')
  @IsString()
  phone_number?: string;

  @ApiProperty({
    description: 'URL for URL button type, may include {{1}} for dynamic URL',
    example: 'https://example.com/{{1}}',
    required: false,
  })
  @ValidateIf(o => o.type === 'URL')
  @IsString()
  @Matches(/^(?:(?:{{[1-3]}})|[^}])*$/, {
    message: 'URL contains invalid variable format. Use {{1}}, {{2}}, or {{3}}.',
  })
  @Validate(SequentialVariablesValidator)
  url?: string;
}

export class CreateTemplateDto {
  @ApiProperty({
    description: 'The name of the template (lowercase, numbers, and underscores only)',
    example: 'hello_world',
  })
  @IsString()
  @Matches(/^[a-z0-9_]+$/, {
    message: 'Template name must contain only lowercase letters, numbers, and underscores',
  })
  name: string;

  @ApiProperty({
    description: 'The category of the template',
    example: 'UTILITY',
    enum: ['AUTHENTICATION', 'MARKETING', 'UTILITY'],
  })
  @IsString()
  @IsIn(['AUTHENTICATION', 'MARKETING', 'UTILITY'])
  category: string;

  @ApiProperty({
    description: 'The language code of the template (e.g., en_US, es_ES)',
    example: 'en_US',
  })
  @IsString()
  @IsIn(['en_US', 'es_ES', 'fr_FR'], {
    message: 'Language code must be a valid locale (e.g., en_US, es_ES, fr_FR)',
  })
  language: string;

  @ApiProperty({
    description: 'The main body content of the template, may include placeholders {{1}} (name), {{2}} (email), {{3}} (phone number)',
    example: 'Hello {{1}}, your email is {{2}} and phone is {{3}}!',
  })
  @IsString()
  @Matches(/^(?:(?:{{[1-3]}})|[^}])*$/, {
    message: 'Body contains invalid variable format. Use {{1}}, {{2}}, or {{3}}.',
  })
  @Validate(SequentialVariablesValidator)
  body: string;

  @ApiProperty({
    description: 'Header type: TEXT, IMAGE, VIDEO, or DOCUMENT',
    example: 'TEXT',
    enum: HeaderTypeEnum,
    required: false,
  })
  @IsOptional()
  @IsEnum(HeaderTypeEnum)
  header_type?: HeaderTypeEnum;

  @ApiProperty({
    description: 'Header content if header_type is TEXT, may include placeholders {{1}} (name), {{2}} (email), {{3}} (phone number)',
    example: 'Welcome {{1}}',
    required: false,
  })
  @ValidateIf(o => o.header_type === HeaderTypeEnum.TEXT)
  @IsString()
  @Matches(/^(?:(?:{{[1-3]}})|[^}])*$/, {
    message: 'Header text contains invalid variable format. Use {{1}}, {{2}}, or {{3}}.',
  })
  @Validate(SequentialVariablesValidator)
  header_text?: string;

  @ApiProperty({
    description: 'Optional footer text for the template',
    example: '© 2025 Company Name',
    required: false,
  })
  @IsOptional()
  @IsString()
  footer?: string;

  @ApiProperty({
    description: 'Optional buttons configuration',
    example: [
      { type: 'QUICK_REPLY', text: 'Confirm' },
      { type: 'PHONE_NUMBER', text: 'Call Us', phone_number: '+1234567890' },
      { type: 'URL', text: 'Visit', url: 'https://example.com/{{1}}' },
    ],
    required: false,
    type: () => [ButtonDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ButtonDto)
  buttons?: ButtonDto[];
}