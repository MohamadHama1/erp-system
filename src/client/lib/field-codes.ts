// What's wrong with a form's fields, by field name: from the browser's own check with the server's
// schema, or from the server's 422. Both read the same way, so a page shows them the same way.
import type { ZodError } from 'zod';

/** A reason our own checks give, such as `check-digit`; the same rule the server's 422 uses. */
const reasonCode = /^[a-z][a-z0-9-]{0,31}$/;

/** What's wrong with each field, by its name: the first problem only. */
export type FieldCodes = Partial<Record<string, string>>;

export function fieldCodesOf(error: ZodError): FieldCodes {
  const codes: FieldCodes = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? 'form');
    const code =
      issue.code === 'custom' && reasonCode.test(issue.message) ? issue.message : issue.code;
    codes[field] ??= code;
  }
  return codes;
}

/** The server's 422 fields, `{ "body.iban": "check-digit" }`, by field name. */
export function fieldCodesFromServer(fields: Readonly<Record<string, string>>): FieldCodes {
  const codes: FieldCodes = {};
  for (const [path, code] of Object.entries(fields)) {
    const field = path.startsWith('body.') ? path.slice(5).split('.')[0] : 'form';
    codes[field ?? 'form'] ??= code;
  }
  return codes;
}
