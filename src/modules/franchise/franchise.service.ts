import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { franchise_applications } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateFranchiseApplicationDto } from './dto/create-franchise-application.dto';

@Injectable()
export class FranchiseService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateFranchiseApplicationDto): Promise<franchise_applications> {
    return this.prisma.franchise_applications.create({
      data: {
        id: `franchise_${randomUUID()}`,
        name: dto.name,
        phone: dto.phone,
        city: dto.city,
        created_at: new Date().toISOString(),
      },
    });
  }
}
