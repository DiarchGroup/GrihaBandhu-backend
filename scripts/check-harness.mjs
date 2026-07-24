import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';

const root = process.cwd();
const failures = [];

const requiredPaths = [
  'AGENTS.md',
  'CLAUDE.md',
  'docs/README.md',
  'docs/ARCHITECTURE.md',
  'docs/QUALITY_SCORE.md',
  'docs/RELIABILITY.md',
  'docs/SECURITY.md',
  'docs/design-docs/index.md',
  'docs/design-docs/core-beliefs.md',
  'docs/exec-plans/README.md',
  'docs/exec-plans/TEMPLATE.md',
  'docs/exec-plans/active/README.md',
  'docs/exec-plans/completed/README.md',
  'docs/exec-plans/tech-debt-tracker.md',
  'docs/product-specs/index.md',
];

function relativePath(path) {
  return path.slice(root.length + 1);
}

function filesUnder(path, extensions) {
  const absolutePath = resolve(root, path);
  if (!existsSync(absolutePath)) {
    return [];
  }

  return readdirSync(absolutePath, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = join(absolutePath, entry.name);
    if (entry.isDirectory()) {
      return filesUnder(relativePath(entryPath), extensions);
    }
    return extensions.includes(extname(entry.name)) ? [entryPath] : [];
  });
}

for (const path of requiredPaths) {
  if (!existsSync(resolve(root, path))) {
    failures.push(`Missing harness source of truth: ${path}`);
  }
}

const agentsPath = resolve(root, 'AGENTS.md');
if (existsSync(agentsPath)) {
  const agentLines = readFileSync(agentsPath, 'utf8').split('\n').length;
  if (agentLines > 120) {
    failures.push(
      `AGENTS.md has ${agentLines} lines; keep it at 120 or fewer and link to docs.`,
    );
  }
}

const markdownFiles = [
  resolve(root, 'AGENTS.md'),
  resolve(root, 'CLAUDE.md'),
  resolve(root, 'README.md'),
  ...filesUnder('docs', ['.md']),
].filter(existsSync);
const markdownLink = /\[[^\]]*]\(([^)]+)\)/g;

for (const markdownPath of markdownFiles) {
  const content = readFileSync(markdownPath, 'utf8');
  for (const match of content.matchAll(markdownLink)) {
    const target = match[1].split('#')[0].trim();
    if (
      !target ||
      target.startsWith('http://') ||
      target.startsWith('https://') ||
      target.startsWith('mailto:')
    ) {
      continue;
    }

    const linkedPath = resolve(dirname(markdownPath), target);
    if (!existsSync(linkedPath)) {
      failures.push(
        `${relativePath(markdownPath)} links to missing local path: ${target}`,
      );
    }
  }
}

const sourceFiles = filesUnder('src', ['.ts']).filter(
  (path) => !path.includes('/generated/'),
);

for (const sourcePath of sourceFiles) {
  const path = relativePath(sourcePath);
  const content = readFileSync(sourcePath, 'utf8');

  if (content.includes('process.env') && path !== 'src/config/app.config.ts') {
    failures.push(
      `${path} reads process.env; map it in src/config/app.config.ts and inject ConfigService.`,
    );
  }

  if (
    path.startsWith('src/common/') &&
    /from\s+['"][^'"]*modules\//.test(content)
  ) {
    failures.push(
      `${path} imports business module code; dependencies must flow modules -> common.`,
    );
  }

  if (
    path.endsWith('.controller.ts') &&
    /(PrismaService|infrastructure\/prisma)/.test(content)
  ) {
    failures.push(
      `${path} reaches Prisma; move data access and business logic into a service.`,
    );
  }

  if (/from\s+['"]@prisma\/client['"]/.test(content)) {
    failures.push(
      `${path} imports @prisma/client directly; use the generated client under src/generated/prisma.`,
    );
  }
}

const migrationsPath = resolve(root, 'prisma/migrations');
if (
  !existsSync(migrationsPath) ||
  !statSync(migrationsPath).isDirectory() ||
  readdirSync(migrationsPath, { withFileTypes: true }).every(
    (entry) => !entry.isDirectory(),
  )
) {
  failures.push(
    'No Prisma migration directory found; schema history is required.',
  );
}

if (failures.length > 0) {
  console.error('Harness checks failed:\n');
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exitCode = 1;
} else {
  console.log(
    `Harness checks passed (${requiredPaths.length} sources of truth, ${markdownFiles.length} Markdown files, ${sourceFiles.length} TypeScript files).`,
  );
}
