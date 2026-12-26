// Downloading a PDF as a person does, and reading what's in it: a quote's or an invoice's (T44), or
// the receipt of an expense (T50).
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { readPdf, type ReadPdf } from '../tests/setup/read-pdf.ts';

/**
 * Clicks Download PDF, and gives back the file and its name.
 * The answer comes through Playwright instead of the browser's own connection. A download manager on
 * the computer, such as IDM, would otherwise take the file over, and the page would never get it.
 */
export async function downloadPdfFile(page: Page): Promise<{ name: string; bytes: Buffer }> {
  const pdfs = /\/((quotes|invoices)\/[0-9a-f-]{36}\/pdf|expenses\/[0-9a-f-]{36}\/receipt)$/;
  await page.route(pdfs, async (route) => route.fulfill({ response: await route.fetch() }));
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const download = await downloading;
  await page.unroute(pdfs);
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

/** The same for a PDF the app made, with what it says. */
export async function downloadPdf(page: Page): Promise<{ name: string; pdf: ReadPdf }> {
  const { name, bytes } = await downloadPdfFile(page);
  return { name, pdf: readPdf(bytes) };
}
