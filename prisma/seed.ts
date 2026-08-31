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

// Shared platform material catalog — seeded with organization_id NULL, so every
// organization can read these but only an organization's own rows are writable
// through /materials. Stable hand-written ids (not material_<uuid>) so re-seeds
// correct drifted rates instead of inserting duplicates.
const PLATFORM_MATERIALS = [
  {
    id: 'aggregate-12',
    name: '12mm Coarse Aggregate',
    category: 'aggregate',
    unit: 'cft',
    rateInr: 60,
    selected: 0,
    description: 'Fine metal for slabs',
  },
  {
    id: 'aggregate-20',
    name: '20mm Coarse Aggregate',
    category: 'aggregate',
    unit: 'cft',
    rateInr: 58,
    selected: 0,
    description: 'Blue metal for concrete',
  },
  {
    id: 'aac-block',
    name: 'AAC Blocks',
    category: 'aggregate',
    unit: 'piece',
    rateInr: 72,
    selected: 0,
    description: 'Lightweight walling option',
  },
  {
    id: 'red-brick',
    name: 'First Class Red Brick',
    category: 'aggregate',
    unit: 'piece',
    rateInr: 9,
    selected: 0,
    description: 'Table-moulded burnt clay brick',
  },
  {
    id: 'fly-ash-brick',
    name: 'Fly Ash Brick',
    category: 'aggregate',
    unit: 'piece',
    rateInr: 7,
    selected: 0,
    description: 'Eco-friendly walling brick',
  },
  {
    id: 'm-sand',
    name: 'Manufactured Sand (M-Sand)',
    category: 'aggregate',
    unit: 'cft',
    rateInr: 46,
    selected: 0,
    description: 'Crusher-graded plastering sand',
  },
  {
    id: 'river-sand',
    name: 'Washed River Sand',
    category: 'aggregate',
    unit: 'cft',
    rateInr: 54,
    selected: 1,
    description: 'Clean river sand for RCC and masonry',
  },
  {
    id: 'opc-43',
    name: 'ACC OPC 43 Grade Cement',
    category: 'cement',
    unit: 'bag',
    rateInr: 395,
    selected: 0,
    description: 'General purpose cement',
  },
  {
    id: 'ppc-cement',
    name: 'Ambuja PPC Cement',
    category: 'cement',
    unit: 'bag',
    rateInr: 385,
    selected: 0,
    description: 'Fly-ash blended, durable finish',
  },
  {
    id: 'white-cement',
    name: 'Birla White Cement',
    category: 'cement',
    unit: 'bag',
    rateInr: 1050,
    selected: 0,
    description: 'For tile grouting and finishes',
  },
  {
    id: 'ready-mix',
    name: 'M25 Ready Mix Concrete',
    category: 'cement',
    unit: 'cum',
    rateInr: 5400,
    selected: 0,
    description: 'Batching-plant RMC, pumped',
  },
  {
    id: 'opc-53',
    name: 'Ultratech OPC 53 Grade Cement',
    category: 'cement',
    unit: 'bag',
    rateInr: 420,
    selected: 1,
    description: 'BIS certified structural cement',
  },
  {
    id: 'apex-exterior',
    name: 'Asian Paints Apex Exterior',
    category: 'finish',
    unit: 'litre',
    rateInr: 380,
    selected: 0,
    description: 'Weatherproof exterior emulsion',
  },
  {
    id: 'asian-royale',
    name: 'Asian Paints Royale Interior',
    category: 'finish',
    unit: 'litre',
    rateInr: 440,
    selected: 1,
    description: 'Silk finish interior paint',
  },
  {
    id: 'granite-slab',
    name: 'Black Galaxy Granite',
    category: 'finish',
    unit: 'sqft',
    rateInr: 180,
    selected: 0,
    description: 'Kitchen platform and steps',
  },
  {
    id: 'upvc-window',
    name: 'Fenesta UPVC Sliding Window',
    category: 'finish',
    unit: 'sqft',
    rateInr: 520,
    selected: 0,
    description: 'Double-glazed, noise resistant',
  },
  {
    id: 'vitrified-tile',
    name: 'Kajaria 600x600 Vitrified Floor Tile',
    category: 'finish',
    unit: 'sqft',
    rateInr: 86,
    selected: 1,
    description: 'Hall and bedroom flooring',
  },
  {
    id: 'kota-stone',
    name: 'Kota Stone Flooring',
    category: 'finish',
    unit: 'sqft',
    rateInr: 52,
    selected: 0,
    description: 'Balcony and utility flooring',
  },
  {
    id: 'wall-tile',
    name: 'Somany 300x600 Wall Tile',
    category: 'finish',
    unit: 'sqft',
    rateInr: 64,
    selected: 0,
    description: 'Bathroom and kitchen dado',
  },
  {
    id: 'wall-primer',
    name: 'Wall Putty & Primer',
    category: 'finish',
    unit: 'kg',
    rateInr: 32,
    selected: 0,
    description: 'Two-coat surface prep',
  },
  {
    id: 'binding-wire',
    name: 'GI Binding Wire',
    category: 'steel',
    unit: 'kg',
    rateInr: 78,
    selected: 0,
    description: '18 gauge annealed wire',
  },
  {
    id: 'structural-pipe',
    name: 'MS Square Pipe',
    category: 'steel',
    unit: 'kg',
    rateInr: 72,
    selected: 0,
    description: 'Railings and shed structures',
  },
  {
    id: 'ms-angle',
    name: 'MS Structural Angle',
    category: 'steel',
    unit: 'kg',
    rateInr: 69,
    selected: 0,
    description: 'For grills and fabrication',
  },
  {
    id: 'tmt-fe500',
    name: 'TMT Fe 500 Steel',
    category: 'steel',
    unit: 'kg',
    rateInr: 61,
    selected: 0,
    description: 'High-yield reinforcement bar',
  },
  {
    id: 'tmt-fe550',
    name: 'TMT Fe 550 Steel',
    category: 'steel',
    unit: 'kg',
    rateInr: 63,
    selected: 1,
    description: 'ISI marked reinforcement steel',
  },
];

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

  for (const material of PLATFORM_MATERIALS) {
    await prisma.materials.upsert({
      where: { id: material.id },
      // organization_id is deliberately absent from `update` — a row an
      // organization has already claimed must not be pulled back to platform
      // scope by a re-seed.
      update: {
        name: material.name,
        category: material.category,
        unit: material.unit,
        rate_inr: material.rateInr,
        selected: material.selected,
        description: material.description,
      },
      create: {
        id: material.id,
        organization_id: null,
        name: material.name,
        category: material.category,
        unit: material.unit,
        rate_inr: material.rateInr,
        selected: material.selected,
        description: material.description,
      },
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
