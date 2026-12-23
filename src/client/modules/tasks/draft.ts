// The project form as typed (SPEC-tasks §3, §13, T38), and the body it sends. It's checked with the
// server's own schema, so a field shows what's wrong before anything is sent.
import {
  projectBody,
  type AssignablePeople,
  type Project,
  type ProjectCustomer,
  type ProjectInput,
  type ProjectPerson,
} from '../../../shared/tasks/project.ts';
import { fieldCodesOf, type FieldCodes } from '../../lib/field-codes.ts';

export interface ProjectDraft {
  name: string;
  description: string;
  customer: ProjectCustomer | null;
  /** Typed in the customer field, but nobody chosen yet. */
  typedCustomer: string;
  memberIds: readonly string[];
}

export const emptyDraft: ProjectDraft = {
  name: '',
  description: '',
  customer: null,
  typedCustomer: '',
  memberIds: [],
};

export function draftOf(project: Project): ProjectDraft {
  return {
    name: project.name,
    description: project.description ?? '',
    customer: project.customer,
    typedCustomer: '',
    memberIds: project.members.map((person) => person.id),
  };
}

/** Whether two drafts would save the same: people ticked in another order are the same people. */
export function sameDraft(a: ProjectDraft, b: ProjectDraft): boolean {
  return (
    a.name === b.name &&
    a.description === b.description &&
    a.customer?.id === b.customer?.id &&
    a.typedCustomer === b.typedCustomer &&
    a.memberIds.length === b.memberIds.length &&
    a.memberIds.every((id) => b.memberIds.includes(id))
  );
}

/** The people ticked, with this one put on or taken off. */
export function toggled(memberIds: readonly string[], id: string): readonly string[] {
  return memberIds.includes(id) ? memberIds.filter((other) => other !== id) : [...memberIds, id];
}

/**
 * Whom the form lists, by name: everyone active, and those on the project whose account was switched
 * off since. They stay until they're taken off, and can't be chosen again after that.
 */
export function choosablePeople(
  people: AssignablePeople['people'],
  members: readonly ProjectPerson[],
  language: string,
): ProjectPerson[] {
  const { compare } = new Intl.Collator(language);
  const active = people.filter((person) => person.active);
  const known = new Set(active.map((person) => person.id));
  return [...active, ...members.filter((member) => !known.has(member.id))].sort((a, b) =>
    compare(a.name, b.name),
  );
}

/** How many open tasks lose their assignee when the people who aren't ticked any more go (§3). */
export function tasksLeftBehind(
  members: readonly ProjectPerson[],
  memberIds: readonly string[],
): number {
  return members
    .filter((member) => !memberIds.includes(member.id))
    .reduce((sum, member) => sum + (member.openTasks ?? 0), 0);
}

export function bodyOf(draft: ProjectDraft): ProjectInput {
  return {
    name: draft.name,
    description: draft.description,
    customerId: draft.customer?.id ?? null,
    memberIds: [...draft.memberIds],
  };
}

/** Checks the form as the server will: the field codes, or none when it's fine. */
export function checkProject(draft: ProjectDraft): FieldCodes | undefined {
  const result = projectBody.safeParse(bodyOf(draft));
  const codes = {
    ...(result.success ? {} : fieldCodesOf(result.error)),
    // Saving would drop what was typed without a word.
    ...(draft.customer === null && draft.typedCustomer.trim() !== ''
      ? { customerId: 'typed' }
      : {}),
  };
  return Object.keys(codes).length === 0 ? undefined : codes;
}
