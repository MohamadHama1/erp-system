// Downloading an export (SPEC-privacy §5, T28). It's a POST, since it needs a fresh code and the
// CSRF token (SES-3), so the browser can't follow a plain link: the page fetches the ZIP and hands
// it to the browser as a download. Nothing is kept: the object URL is released afterwards.
import type { ExportRequest } from '../../../shared/privacy/api.ts';
import { api } from '../../lib/api.ts';

/** Asks the browser to save a file the page holds, under the given name. */
export function saveFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // The download has started by then; the browser keeps its own copy.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Exports a member or the whole company, and saves the ZIP. Throws the server's ApiError. */
export async function downloadExport(apiBase: string, body: ExportRequest): Promise<void> {
  const { file, name } = await api.postForFile(
    `${apiBase}/privacy/export`,
    body,
    `erp-system-${body.scope}-export.zip`,
  );
  saveFile(file, name);
}
