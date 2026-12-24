// Handing a file the page holds to the browser as a download: an export (T28) or a PDF (T44).

/** Asks the browser to save a file under the given name. Nothing is kept: its address is let go. */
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
