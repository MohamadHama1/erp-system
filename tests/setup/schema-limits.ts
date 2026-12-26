// What a route's schema lets in without a limit (INP-1): a text of any length, a list with any number
// of entries, or a number that needn't be whole. A text counts as limited by a most it may have, or by
// a pattern that only fits so many characters, such as a date's.
import { z } from 'zod';

/** A pattern from the first to the last character, with nothing in it that repeats without end. */
function isBounded(pattern: RegExp): boolean {
  const bare = pattern.source.replace(/\\./g, 'x').replace(/\[[^\]]*\]/g, 'x');
  return /^\^.*\$$/.test(bare) && !/[*+]|\{\d+,\}/.test(bare);
}

/** The definitions of a schema's checks, and its own when it's a format such as a date. */
function checksOf(schema: z.core.$ZodType): Record<string, unknown>[] {
  const { def } = schema._zod;
  return [def, ...(def.checks ?? []).map((check) => check._zod.def)] as unknown as Record<
    string,
    unknown
  >[];
}

const hasMost = (schema: z.core.$ZodType) =>
  checksOf(schema).some(({ check }) => check === 'max_length' || check === 'length_equals');

const isText = (schema: z.core.$ZodType) =>
  schema instanceof z.core.$ZodString &&
  (hasMost(schema) ||
    checksOf(schema).some(({ pattern }) => pattern instanceof RegExp && isBounded(pattern)));

/** Where a schema has no limit, as paths such as `body.lines[].quantity`. */
export function withoutLimit(schema: z.core.$ZodType, path: string): string[] {
  const inside = (inner: z.core.$ZodType) => withoutLimit(inner, path);
  if (schema instanceof z.core.$ZodObject) {
    const { shape } = schema._zod.def;
    return Object.entries(shape).flatMap(([key, field]) => withoutLimit(field, `${path}.${key}`));
  }
  if (schema instanceof z.core.$ZodArray) {
    const { element } = schema._zod.def;
    return [...(hasMost(schema) ? [] : [path]), ...withoutLimit(element, `${path}[]`)];
  }
  if (schema instanceof z.core.$ZodUnion) return schema._zod.def.options.flatMap(inside);
  if (
    schema instanceof z.core.$ZodNullable ||
    schema instanceof z.core.$ZodOptional ||
    schema instanceof z.core.$ZodDefault
  ) {
    return inside(schema._zod.def.innerType);
  }
  // A pipe goes on with what its first part gave: line breaks made one kind, then the length.
  if (schema instanceof z.core.$ZodPipe) {
    const { in: first, out } = schema._zod.def;
    const problems = inside(first);
    return problems.length > 0 && out instanceof z.core.$ZodPipe
      ? inside(out)
      : isText(out)
        ? []
        : problems;
  }
  if (schema instanceof z.core.$ZodString) return isText(schema) ? [] : [path];
  if (schema instanceof z.core.$ZodNumber) {
    return checksOf(schema).some(({ format }) => format === 'safeint') ? [] : [path];
  }
  const { type } = schema._zod.def;
  return ['enum', 'literal', 'boolean', 'null'].includes(type) ? [] : [`${path} (${type})`];
}
