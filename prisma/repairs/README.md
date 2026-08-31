# Prisma Repair Scripts

These scripts repair a known, partially baselined schema without deleting data.
They are not ordinary Prisma migrations: run the associated `migrate resolve`
commands first so Prisma can record the original migration as completed.

## `20260811063104_boq.sql`

Use only when `20260811063104_boq` fails because
`materials.hsn_sac_code` already exists. It preserves that column and applies
the rest of the migration's intended schema changes.

```bash
pnpm exec prisma migrate resolve --rolled-back 20260811063104_boq
pnpm exec prisma db execute --file prisma/repairs/20260811063104_boq.sql
pnpm exec prisma migrate resolve --applied 20260811063104_boq
pnpm exec prisma migrate deploy
pnpm exec prisma migrate status
```

Run these commands only against the database whose migration failed. Do not use
this script on a database where the migration is already healthy.

## `20260811091259_name_estimates.sql`

Use only when `20260811091259_name_estimates` fails because the `estimates`
table already exists. It adds any missing `boq_lines` columns, indexes, and
foreign keys without changing existing estimates.

```bash
pnpm exec prisma migrate resolve --rolled-back 20260811091259_name_estimates
pnpm exec prisma db execute --file prisma/repairs/20260811091259_name_estimates.sql
pnpm exec prisma migrate resolve --applied 20260811091259_name_estimates
pnpm exec prisma migrate deploy
pnpm exec prisma migrate status
```
