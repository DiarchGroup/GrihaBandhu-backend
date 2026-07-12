import { Body, Controller, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { CreateFranchiseApplicationDto } from './dto/create-franchise-application.dto';
import { FranchiseService } from './franchise.service';

@ApiTags('franchise')
@Controller('franchise/applications')
export class FranchiseController {
  constructor(private readonly franchiseService: FranchiseService) {}

  @Public()
  @Post()
  @ApiOperation({ summary: 'Submit a public franchise application' })
  create(@Body() dto: CreateFranchiseApplicationDto) {
    return this.franchiseService.create(dto);
  }
}
