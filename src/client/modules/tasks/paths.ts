// Where the project pages live (SPEC-tasks §13, T38), and what they tell each other when moving.
import { workspaceHref } from '../identity/paths.ts';

export function projectsHref(workspace: string): string {
  return workspaceHref(workspace, '/projects');
}

export function newProjectHref(workspace: string): string {
  return `${projectsHref(workspace)}/new`;
}

export function projectHref(workspace: string, id: string): string {
  return `${projectsHref(workspace)}/${encodeURIComponent(id)}`;
}

export function editProjectHref(workspace: string, id: string): string {
  return `${projectHref(workspace, id)}/edit`;
}

/** The list, told after a project was deleted, to say so once. */
export interface ProjectsState {
  deleted?: string;
}

/** One project's page. */
export interface ProjectState {
  /** The list it was opened from: its query, so going back finds the same projects. */
  list?: string;
  /** What the form just did, for the page to say once. */
  done?: 'added' | 'saved';
}
