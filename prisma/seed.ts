import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
});
const prisma = new PrismaClient({ adapter });

async function main() {
  await prisma.users.upsert({
    where: { email: 'admin@diarchgo.com' },
    update: {},
    create: {
      id: 'user_seed_admin_diarchgo',
      email: 'admin@diarchgo.com',
      name: 'Admin',
    },
  });
  console.log('Seeding complete');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
