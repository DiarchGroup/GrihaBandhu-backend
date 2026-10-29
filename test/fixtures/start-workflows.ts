import { createWorkflowsFixture } from './workflows';
async function main() {
  const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
  if (!url)
    throw new Error(
      'WORKFLOW_FIXTURE_DATABASE_URL must explicitly select the disposable fixture database',
    );
  const fixture = await createWorkflowsFixture(url, true);
  await fixture.reset();
  await fixture.app.listen(4314, '127.0.0.1');
  process.stdout.write(
    'Workflow fixture listening at http://127.0.0.1:4314/api/v1/health\n',
  );
  const close = () => {
    void fixture.close().then(() => process.exit(0));
  };
  process.on('SIGTERM', close);
  process.on('SIGINT', close);
}
void main();
