import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import {
  PERMISSION_CATALOG,
  ROLE_CATALOG,
} from '../src/common/constants/permissions';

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

  // RBAC catalog — permissions.id IS the permission code. Upsert by id, with a
  // populated `update` so re-seeding fixes drifted descriptions/categories.
  for (const permission of PERMISSION_CATALOG) {
    await prisma.permissions.upsert({
      where: { id: permission.code },
      update: {
        description: permission.description,
        category: permission.category,
      },
      create: {
        id: permission.code,
        description: permission.description,
        category: permission.category,
      },
    });
  }

  for (const role of ROLE_CATALOG) {
    await prisma.roles.upsert({
      where: { id: role.id },
      update: {
        name: role.name,
        description: role.description,
        scope: role.scope,
      },
      create: {
        id: role.id,
        name: role.name,
        description: role.description,
        scope: role.scope,
      },
    });

    for (const code of role.permissions) {
      await prisma.role_permissions.upsert({
        where: {
          role_id_permission_id: { role_id: role.id, permission_id: code },
        },
        update: {},
        create: { role_id: role.id, permission_id: code },
      });
    }

    // Prune grants no longer in the catalog — a stale grant is a live privilege.
    await prisma.role_permissions.deleteMany({
      where: { role_id: role.id, permission_id: { notIn: role.permissions } },
    });
  }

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
