// Where the project pages (T38) and the task pages (T39) live (SPEC-tasks §13), and what they tell
// each other when moving.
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
  /** A task that was just deleted from here, to say so once. */
  deletedTask?: string;
}

export function tasksHref(workspace: string): string {
  return workspaceHref(workspace, '/tasks');
}

/** The form for a new task, in this project if one is named. */
export function newTaskHref(workspace: string, projectId?: string): string {
  const query = projectId === undefined ? '' : `?project=${encodeURIComponent(projectId)}`;
  return `${tasksHref(workspace)}/new${query}`;
}

export function taskHref(workspace: string, id: string): string {
  return `${tasksHref(workspace)}/${encodeURIComponent(id)}`;
}

export function editTaskHref(workspace: string, id: string): string {
  return `${taskHref(workspace, id)}/edit`;
}

/** The list a task was opened from, so going back finds the same tasks. */
export interface TaskOrigin {
  /** Its project, when the list is on a project's page. */
  project?: string;
  query: string;
}

/** The page with that list, or the plain task list when a task was opened by its address. */
export function originHref(workspace: string, from: TaskOrigin | undefined): string {
  const page =
    from?.project === undefined ? tasksHref(workspace) : projectHref(workspace, from.project);
  return `${page}${from?.query ?? ''}`;
}

/** The task list, told after a task was deleted, to say so once. */
export interface TasksState {
  deleted?: string;
}

/** One task's page, and its form. */
export interface TaskState {
  from?: TaskOrigin;
  /** What the form just did, for the page to say once. */
  done?: 'added' | 'saved';
}
