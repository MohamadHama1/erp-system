// What a project may hold and what its addresses may say (SPEC-tasks §3, §11, T38).
import { describe, expect, it } from 'vitest';
import {
  emptyProject,
  maxDescriptionLength,
  maxProjectMembers,
  projectBody,
  projectListQuery,
  projectParams,
  projectSaveBody,
  projectStatusBody,
  type ProjectInput,
} from './project.ts';

const id = (n: number) => `0b1c2d3e-4f50-4617-8293-${String(n).padStart(12, '0')}`;
const terrace: ProjectInput = {
  name: 'New terrace',
  description: 'Six tables.\nTwelve chairs.',
  customerId: id(1),
  memberIds: [id(2), id(3)],
};
const parsed = (change: Record<string, unknown>) =>
  projectBody.safeParse({ ...terrace, ...change });
const problem = (change: Record<string, unknown>) => parsed(change).error?.issues[0]?.code;

describe('a project', () => {
  it('keeps every field, and needs only a name', () => {
    expect(projectBody.parse(terrace)).toEqual(terrace);
    expect(projectBody.parse({ ...emptyProject, name: 'Website' })).toEqual({
      name: 'Website',
      description: null,
      customerId: null,
      memberIds: [],
    });
  });

  it('has a name of 1 to 100 characters on one line', () => {
    expect(projectBody.parse({ ...terrace, name: '  Mo\u0308bler ' }).name).toBe('Möbler');
    expect(parsed({ name: 'å'.repeat(100) }).success).toBe(true);
    expect(problem({ name: 'å'.repeat(101) })).toBe('too_big');
    for (const empty of ['', '   ']) expect(problem({ name: empty })).toBe('too_small');
    expect(parsed({ name: 'Two\nlines' }).success).toBe(false);
  });

  it('has a description of up to 2,000 characters that keeps its lines', () => {
    expect(projectBody.parse({ ...terrace, description: ' one\r\ntwo ' }).description).toBe(
      'one\ntwo',
    );
    expect(projectBody.parse({ ...terrace, description: ' \n ' }).description).toBeNull();
    expect(parsed({ description: 'ö'.repeat(maxDescriptionLength) }).success).toBe(true);
    expect(problem({ description: 'ö'.repeat(maxDescriptionLength + 1) })).toBe('too_big');
    expect(parsed({ description: 'Paid\u0000 in full' }).success).toBe(false);
  });

  it('has each member once, and no more than the limit', () => {
    expect(projectBody.parse({ ...terrace, memberIds: [id(2), id(3), id(2)] }).memberIds).toEqual([
      id(2),
      id(3),
    ]);
    const many = Array.from({ length: maxProjectMembers + 1 }, (_, n) => id(n));
    expect(parsed({ memberIds: many.slice(1) }).success).toBe(true);
    expect(problem({ memberIds: many })).toBe('too_big');
    expect(parsed({ memberIds: ['johan'] }).success).toBe(false);
  });

  it('names no creator, time, status or company', () => {
    for (const extra of ['createdBy', 'createdAt', 'status', 'companyId', 'id']) {
      expect(problem({ [extra]: id(9) })).toBe('unrecognized_keys');
    }
  });

  it('is saved with the version the change started from', () => {
    const updatedAt = '2026-12-23T09:00:00.000Z';
    expect(projectSaveBody.parse({ ...terrace, updatedAt })).toEqual({ ...terrace, updatedAt });
    expect(projectSaveBody.safeParse(terrace).success).toBe(false);
    expect(projectSaveBody.safeParse({ ...terrace, updatedAt: 'today' }).success).toBe(false);
  });

  it('changes status by naming the one it had', () => {
    expect(projectStatusBody.safeParse({ from: 'active', to: 'archived' }).success).toBe(true);
    for (const body of [{ to: 'done' }, { from: 'active', to: 'deleted' }, { status: 'done' }]) {
      expect(projectStatusBody.safeParse(body).success).toBe(false);
    }
  });
});

describe('the projects’ URLs', () => {
  it('open on the first page of the active ones', () => {
    expect(projectListQuery.parse({})).toEqual({ status: 'active', language: 'en', page: 1 });
    expect(projectListQuery.parse({ status: 'done', language: 'sv', page: '3' })).toEqual({
      status: 'done',
      language: 'sv',
      page: 3,
    });
  });

  it('take codes, numbers and IDs, and nothing else', () => {
    for (const query of [
      { status: 'everything' },
      { page: '0' },
      { page: '-1' },
      { page: '1.5' },
      { page: '99999999' },
      { page: '1e3' },
      { language: 'fr' },
      { search: 'Kafé Måsen' },
    ]) {
      expect([query, projectListQuery.safeParse(query).success]).toEqual([query, false]);
    }
    expect(projectParams.safeParse({ workspace: 'nordvik-lund', id: id(1) }).success).toBe(true);
    expect(projectParams.safeParse({ workspace: 'nordvik-lund', id: 'terrace' }).success).toBe(
      false,
    );
  });
});
