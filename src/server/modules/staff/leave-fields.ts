// The encrypted columns of leave (DB-3, SPEC-staff §9, T35): its type, its comment and the note with
// a rejection. Each is tied to its row, so one person's sealed type can't be moved to another's
// leave. A type is sealed as one letter: every ciphertext is as long as the next, and doesn't give
// away which it is.
import type { LeaveType } from '../../../shared/staff/leave.ts';
import type { leaveRequests } from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';

type Row = Pick<
  typeof leaveRequests.$inferSelect,
  'id' | 'companyId' | 'type' | 'comment' | 'decisionNote'
>;
type Column = 'type' | 'comment' | 'decision_note';
/** Which leave a value belongs to. */
type At = Pick<Row, 'id' | 'companyId'>;

const letters = {
  vacation: 'v',
  special: 's',
  unpaid: 'u',
  sick: 'i',
} as const satisfies Record<LeaveType, string>;
const types = Object.keys(letters) as LeaveType[];

export interface LeaveFields {
  sealType(leave: At, type: LeaveType): string;
  openType(leave: At & Pick<Row, 'type'>): LeaveType;
  sealText(leave: At, column: Exclude<Column, 'type'>, text: string | null): string | null;
  openTexts(leave: Row): { comment: string | null; decisionNote: string | null };
}

export function leaveFields(cipher: FieldCipher): LeaveFields {
  const where = (leave: At, column: Column) => ({
    companyId: leave.companyId,
    column,
    rowId: leave.id,
  });
  const open = (leave: At, column: Column, sealed: string | null) =>
    sealed === null ? null : cipher.decrypt(sealed, where(leave, column));
  return {
    sealType: (leave, type) => cipher.encrypt(letters[type], where(leave, 'type')),
    openType(leave) {
      const letter = cipher.decrypt(leave.type, where(leave, 'type'));
      const type = types.find((one) => letters[one] === letter);
      if (type === undefined) throw new Error('unknown type of leave');
      return type;
    },
    sealText: (leave, column, text) =>
      text === null ? null : cipher.encrypt(text, where(leave, column)),
    openTexts: (leave) => ({
      comment: open(leave, 'comment', leave.comment),
      decisionNote: open(leave, 'decision_note', leave.decisionNote),
    }),
  };
}
