import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { contact_messages } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateContactMessageDto } from './dto/create-contact-message.dto';

@Injectable()
export class ContactService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateContactMessageDto): Promise<contact_messages> {
    return this.prisma.contact_messages.create({
      data: {
        id: `contact_${randomUUID()}`,
        name: dto.name,
        phone: dto.phone,
        email: dto.email,
        city: dto.city,
        plot_size: dto.plotSize,
        help_type: dto.helpType,
        message: dto.message,
        created_at: new Date().toISOString(),
      },
    });
  }

  async findAll(
    page = 1,
    limit = 20,
  ): Promise<contact_messages[]> {
    const safePage =
      Number.isInteger(page) && page > 0 ? page : 1;

    const safeLimit =
      Number.isInteger(limit) && limit > 0
        ? Math.min(limit, 100)
        : 20;

    return this.prisma.contact_messages.findMany({
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
      orderBy: {
        created_at: 'desc',
      },
    });
  }
}
