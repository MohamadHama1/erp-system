// The daily job on the production build (SPEC-privacy §9–§11, T30). hPanel's cron calls it the way
// this does: a POST with the token in a header, and no body, cookie or CSRF token.
import { expect, test } from './fixtures.ts';

const daily = '/api/jobs/daily';

test('runs the backup and the retention steps with the token, and is a 404 without it', async ({
  request,
}) => {
  const refused = await request.post(daily);
  expect(refused.status()).toBe(404);
  expect(await refused.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });

  const done = await request.post(daily, {
    headers: { authorization: `Bearer ${process.env.E2E_JOBS_TOKEN ?? ''}` },
  });
  expect(done.status()).toBe(200);
  const body = (await done.json()) as {
    outcome: string;
    steps: { step: string; ok: boolean; count: number }[];
  };
  expect(body.steps.filter((step) => !step.ok)).toEqual([]);
  expect(body.outcome).toBe('succeeded');
  expect(body.steps[0]).toMatchObject({ step: 'database-backup', ok: true });
});
