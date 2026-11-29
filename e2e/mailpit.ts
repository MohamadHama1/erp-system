// Mailpit for the browser tests: the e2e server sends to it, and tests read what was sent through
// its API (SPEC-identity §9). Ports of its own, so a Mailpit used for development keeps running.
import type { APIRequestContext } from '@playwright/test';

export const mailpit = { smtp: 1125, http: 8125 } as const;

interface Summary {
  ID: string;
}

/** The plain text of the newest email to an address, waiting up to 10 seconds for it to arrive. */
export async function latestEmailTo(request: APIRequestContext, address: string): Promise<string> {
  const base = `http://127.0.0.1:${mailpit.http}/api/v1`;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const search = await request.get(`${base}/search`, {
      params: { query: `to:"${address}"`, limit: '1' },
    });
    const { messages } = (await search.json()) as { messages: Summary[] };
    const [newest] = messages;
    if (newest !== undefined) {
      const message = await request.get(`${base}/message/${newest.ID}`);
      return ((await message.json()) as { Text: string }).Text;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no email to ${address} within 10 seconds`);
}
