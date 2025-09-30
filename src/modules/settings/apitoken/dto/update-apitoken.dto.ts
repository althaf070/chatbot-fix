import { PartialType } from '@nestjs/swagger';
import { CreateApitokenDto } from './create-apitoken.dto';

export class UpdateApitokenDto extends PartialType(CreateApitokenDto) {}
