import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { users } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(createUserDto: CreateUserDto): Promise<users> {
    const existing = await this.prisma.users.findUnique({
      where: { email: createUserDto.email },
    });
    if (existing) {
      throw new ConflictException(
        `User with email ${createUserDto.email} already exists`,
      );
    }
    return this.prisma.users.create({ data: createUserDto });
  }

  findAll(): Promise<users[]> {
    return this.prisma.users.findMany();
  }

  async findOne(id: string): Promise<users> {
    const user = await this.prisma.users.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException(`User with id ${id} not found`);
    }
    return user;
  }

  async update(id: string, updateUserDto: UpdateUserDto): Promise<users> {
    await this.findOne(id);
    return this.prisma.users.update({ where: { id }, data: updateUserDto });
  }

  async remove(id: string): Promise<users> {
    await this.findOne(id);
    return this.prisma.users.delete({ where: { id } });
  }

  upsertFromWorkos(data: {
    id: string;
    email: string;
    name: string | null;
  }): Promise<users> {
    return this.prisma.users.upsert({
      where: { id: data.id },
      update: { email: data.email, name: data.name },
      create: { id: data.id, email: data.email, name: data.name },
    });
  }

  async removeByIdIfExists(id: string): Promise<void> {
    await this.prisma.users.deleteMany({ where: { id } });
  }
}
