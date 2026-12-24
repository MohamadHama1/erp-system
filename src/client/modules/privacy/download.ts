// Downloading an export (SPEC-privacy §5, T28). It's a POST, since it needs a fresh code and the
// CSRF token (SES-3), so the browser can't follow a plain link: the page fetches the ZIP and hands
// it to the browser as a download.
import type { ExportRequest } from '../../../shared/privacy/api.ts';
import { api } from '../../lib/api.ts';
import { saveFile } from '../../lib/save-file.ts';

/** Exports a member or the whole company, and saves the ZIP. Throws the server's ApiError. */
export async function downloadExport(apiBase: string, body: ExportRequest): Promise<void> {
  const { file, name } = await api.postForFile(
    `${apiBase}/privacy/export`,
    body,
    `erp-system-${body.scope}-export.zip`,
  );
  saveFile(file, name);
}
