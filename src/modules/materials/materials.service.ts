import { Injectable } from '@nestjs/common';
import { materials } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

@Injectable()
export class MaterialsService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(category?: string): Promise<materials[]> {
    return this.prisma.materials.findMany({
      where: category ? { category } : undefined,
    });
  }
}
