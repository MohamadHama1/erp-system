import { describe, expect, it } from 'vitest';
import type { Project } from '../../../shared/tasks/project.ts';
import {
  bodyOf,
  checkProject,
  choosablePeople,
  draftOf,
  emptyDraft,
  sameDraft,
  toggled,
} from './draft.ts';

const layla = { id: '1c0f3e1c-6a55-4f0e-9d3d-0d6a7c3b1a01', name: 'Layla Haddad', active: true };
const sven = { id: '1c0f3e1c-6a55-4f0e-9d3d-0d6a7c3b1a02', name: 'Sven Åberg', active: false };
const project: Project = {
  id: '1c0f3e1c-6a55-4f0e-9d3d-0d6a7c3b1a03',
  name: 'Uteservering',
  description: 'Sex bord.\nTolv stolar.',
  customer: { id: '1c0f3e1c-6a55-4f0e-9d3d-0d6a7c3b1a04', name: 'Kafé Måsen', archived: false },
  members: [layla, sven],
  status: 'active',
  createdBy: 'Johan Ek',
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
};

describe('the project form', () => {
  it('sends back what the project held', () => {
    expect(bodyOf(draftOf(project))).toEqual({
      name: 'Uteservering',
      description: 'Sex bord.\nTolv stolar.',
      customerId: project.customer?.id,
      memberIds: [layla.id, sven.id],
    });
    expect(checkProject(draftOf(project))).toBeUndefined();
  });

  it('needs a name, and sends no empty description or customer', () => {
    expect(checkProject(emptyDraft)).toEqual({ name: 'too_small' });
    expect(bodyOf({ ...emptyDraft, name: 'Lager' })).toEqual({
      name: 'Lager',
      description: '',
      customerId: null,
      memberIds: [],
    });
    expect(checkProject({ ...emptyDraft, name: 'Lager' })).toBeUndefined();
  });

  it('says when a description is too long, or a customer was typed but not chosen', () => {
    const draft = { ...emptyDraft, name: 'Lager', description: 'x'.repeat(2001) };
    expect(checkProject({ ...draft, typedCustomer: ' Kafé ' })).toEqual({
      description: 'too_big',
      customerId: 'typed',
    });
    // Spaces alone aren't a customer.
    expect(checkProject({ ...emptyDraft, name: 'Lager', typedCustomer: '  ' })).toBeUndefined();
  });

  it('knows whether anything changed, whatever order the people were ticked in', () => {
    const draft = draftOf(project);
    expect(sameDraft(draft, draftOf(project))).toBe(true);
    const twice = toggled(toggled(draft.memberIds, layla.id), layla.id);
    expect(twice).toEqual([sven.id, layla.id]);
    expect(sameDraft(draft, { ...draft, memberIds: twice })).toBe(true);
    expect(sameDraft(draft, { ...draft, memberIds: [sven.id] })).toBe(false);
    expect(sameDraft(draft, { ...draft, customer: null })).toBe(false);
    expect(sameDraft(draft, { ...draft, typedCustomer: 'K' })).toBe(false);
  });
});

describe('the people to choose from', () => {
  it('are everyone active, and those on the project who were switched off, by name', () => {
    const people = [
      { id: layla.id, name: 'Layla Haddad' },
      { id: 'omar', name: 'Omar Öst' },
      { id: 'asa', name: 'Åsa Ek' },
    ];
    expect(choosablePeople(people, project.members, 'sv')).toEqual([
      layla,
      { id: 'omar', name: 'Omar Öst', active: true },
      sven,
      { id: 'asa', name: 'Åsa Ek', active: true },
    ]);
  });
});
