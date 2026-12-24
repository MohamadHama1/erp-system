// Downloading a quote's or an invoice's PDF as a person does, and reading what's in it (T44).
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { readPdf, type ReadPdf } from '../tests/setup/read-pdf.ts';

/**
 * Clicks Download PDF, and gives back the file's name and what it says.
 * The answer comes through Playwright instead of the browser's own connection. A download manager on
 * the computer, such as IDM, would otherwise take the file over, and the page would never get it.
 */
export async function downloadPdf(page: Page): Promise<{ name: string; pdf: ReadPdf }> {
  const pdfs = /\/(quotes|invoices)\/[0-9a-f-]{36}\/pdf$/;
  await page.route(pdfs, async (route) => route.fulfill({ response: await route.fetch() }));
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const download = await downloading;
  await page.unroute(pdfs);
  return {
    name: download.suggestedFilename(),
    pdf: readPdf(await readFile(await download.path())),
  };
}
