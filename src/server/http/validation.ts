// Zod validation for every route (SPEC-platform §5 step 10, INP-1).
// Our own few lines instead of fastify-type-provider-zod, which pulls in @fastify/swagger and
// openapi-types as required peers we'd never use (DEP-3).
import type { FastifyInstance, FastifyTypeProvider } from 'fastify';
import { ZodError, z } from 'zod';

/** Lets `app.withTypeProvider<ZodTypeProvider>()` type `request.body` etc. from the Zod schemas. */
export interface ZodTypeProvider extends FastifyTypeProvider {
  validator: this['schema'] extends z.ZodType ? z.output<this['schema']> : unknown;
  serializer: this['schema'] extends z.ZodType ? z.input<this['schema']> : unknown;
}

function isZodSchema(value: unknown): value is z.ZodType {
  return typeof value === 'object' && value !== null && 'safeParse' in value;
}

/**
 * The body schema of a write route that reads no body: one sent anyway gets 422 (INP-1). Fastify
 * hands the validator `null` when a request has no body.
 */
export const noBody = z.null();

export function registerValidation(app: FastifyInstance): void {
  app.setValidatorCompiler(({ schema }) => {
    if (!isZodSchema(schema)) throw new Error('Route schemas must be Zod schemas');
    return (data: unknown) => {
      const result = schema.safeParse(data);
      return result.success ? { value: result.data } : { error: result.error };
    };
  });
  // Responses are plain JSON. Routes return explicit DTOs instead of response schemas.
  app.setSerializerCompiler(() => (data) => JSON.stringify(data));
}

/**
 * Field errors for a 422 response: `{ "body.name": "too_big" }`.
 * Values are Zod issue codes, never messages, and unknown field names aren't repeated either,
 * so nothing the client sent is echoed back. Known paths come from our own schemas.
 */
export function fieldErrors(error: ZodError, context: string | undefined): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = [context, ...issue.path.map(String)].filter(Boolean).join('.');
    fields[path || 'request'] = issue.code;
  }
  return fields;
}

export { ZodError };
