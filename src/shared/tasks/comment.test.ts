// What a comment may hold, and its addresses (SPEC-tasks §8, §11, T41). The rules themselves are the
// notes', tested in customers/note.test.ts.
import { describe, expect, it } from 'vitest';
import { noteBody } from '../customers/note.ts';
import { commentBody, commentListQuery, commentParams, maxCommentLength } from './comment.ts';

const parsed = (body: unknown) => commentBody.safeParse({ body });

describe('a comment', () => {
  it('goes by the same rules as a note on a customer, so people learn them once', () => {
    expect(commentBody).toBe(noteBody);
  });

  it('is plain text of 1 to 2,000 characters that keeps its lines', () => {
    expect(maxCommentLength).toBe(2000);
    expect(commentBody.parse({ body: ' Ring först.\r\n\r\n– Åsa ' }).body).toBe(
      'Ring först.\n\n– Åsa',
    );
    expect(parsed('å'.repeat(2000)).success).toBe(true);
    expect(parsed('å'.repeat(2001)).error?.issues[0]?.code).toBe('too_big');
    expect(parsed(' \n ').error?.issues[0]?.code).toBe('too_small');
    expect(parsed('Done\u0000').success).toBe(false);
  });

  it('names no author, time, task or company', () => {
    for (const extra of ['author', 'authorUserId', 'createdAt', 'taskId', 'companyId', 'mine']) {
      expect(commentBody.safeParse({ body: 'Hello', [extra]: 'x' }).success).toBe(false);
    }
  });
});

describe('the comments’ addresses', () => {
  const id = '0b1c2d3e-4f50-4617-8293-a4b5c6d7e8f9';
  const params = { workspace: 'nordvik-lund', id, commentId: id };

  it('take a cursor and IDs, and nothing else', () => {
    expect(commentListQuery.safeParse({}).success).toBe(true);
    expect(commentListQuery.safeParse({ before: `1766000000000.${id}` }).success).toBe(true);
    expect(commentListQuery.safeParse({ before: 'yesterday' }).success).toBe(false);
    expect(commentListQuery.safeParse({ author: id }).success).toBe(false);
    expect(commentParams.safeParse(params).success).toBe(true);
    expect(commentParams.safeParse({ ...params, commentId: '1' }).success).toBe(false);
    expect(commentParams.safeParse({ ...params, noteId: id }).success).toBe(false);
  });
});
