// What a note may hold (SPEC-customers §6, T33).
import { describe, expect, it } from 'vitest';
import { maxNoteLength, noteBody, noteListQuery, noteParams } from './note.ts';

const parsed = (body: unknown) => noteBody.safeParse({ body });
const text = (body: string) => noteBody.parse({ body }).body;

describe('a note', () => {
  it('is plain text that keeps its lines, tabs and emoji', () => {
    expect(text('Ring före 9.\n\n\t– Åsa 👩‍🍳')).toBe('Ring före 9.\n\n\t– Åsa 👩‍🍳');
  });

  it('has one kind of line break, one form of each accent, and no space around it', () => {
    expect(text('  one\r\ntwo\rthree\n\n ')).toBe('one\ntwo\nthree');
    expect(text('Mo\u0308ller')).toBe('Möller');
  });

  it('holds 1 to 2,000 characters, line breaks included', () => {
    const longest = `${'å'.repeat(maxNoteLength - 2)}\nö`;
    expect(text(longest)).toBe(longest);
    expect(parsed(`${longest}!`).error?.issues[0]?.code).toBe('too_big');
    for (const empty of ['', '   ', '\r\n\t\n']) {
      expect(parsed(empty).error?.issues[0]?.code).toBe('too_small');
    }
  });

  it.each(['\u0000', '\u0007', '\u001b[31m', '\u0085', '\u009f'])(
    'refuses the control character in %j',
    (character) => {
      expect(parsed(`Paid${character} in full`).success).toBe(false);
    },
  );

  it('names no author, time or company', () => {
    for (const extra of ['author', 'authorUserId', 'createdAt', 'companyId', 'mine']) {
      expect(noteBody.safeParse({ body: 'Hello', [extra]: 'x' }).success).toBe(false);
    }
    for (const body of [null, 7, ['Hello'], undefined]) expect(parsed(body).success).toBe(false);
  });
});

describe('the notes’ URLs', () => {
  const id = '0b1c2d3e-4f50-4617-8293-a4b5c6d7e8f9';

  it('take a cursor and IDs, and nothing else', () => {
    expect(noteListQuery.safeParse({}).success).toBe(true);
    expect(noteListQuery.safeParse({ before: `1766000000000.${id}` }).success).toBe(true);
    expect(noteListQuery.safeParse({ before: 'yesterday' }).success).toBe(false);
    expect(noteListQuery.safeParse({ author: id }).success).toBe(false);
    expect(noteParams.safeParse({ workspace: 'nordvik-lund', id, noteId: id }).success).toBe(true);
    expect(noteParams.safeParse({ workspace: 'nordvik-lund', id, noteId: '1' }).success).toBe(
      false,
    );
    expect(noteParams.safeParse({ workspace: 'nordvik-lund', id, noteId: id, x: 1 }).success).toBe(
      false,
    );
  });
});
