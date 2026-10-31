// Fail instead of reporting a green suite with every database test skipped.
for (const name of [
  'WORKFLOW_FIXTURE_DATABASE_URL',
  'FEATURE_FIXTURE_DATABASE_URL',
]) {
  const raw = process.env[name];
  if (!raw)
    throw new Error(
      `${name} must explicitly select the isolated workflow database`,
    );
  const url = new URL(raw);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    url.port !== '5439' ||
    url.pathname !== '/grihabandhu_fixture' ||
    url.search ||
    url.hash
  )
    throw new Error(
      `${name} must select localhost:5439/grihabandhu_fixture without connection overrides`,
    );
}
