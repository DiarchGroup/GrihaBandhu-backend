import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
});
const prisma = new PrismaClient({ adapter });

async function main() {
  const users = [
    {
      email: "admin@diarchgo.com",
      name: "Admin",
    },
    {
      email: "john.doe@example.com",
      name: "John Doe",
    },
    {
      email: "jane.smith@example.com",
      name: "Jane Smith",
    },
    {
      email: "alice.johnson@example.com",
      name: "Alice Johnson",
    },
    {
      email: "bob.williams@example.com",
      name: "Bob Williams",
    },
  ];

  for (const user of users) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: user,
      create: user,
    });
  }

  console.log(`Seeded ${users.length} users`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
