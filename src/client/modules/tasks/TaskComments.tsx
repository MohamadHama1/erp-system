// The comments on a task's page (SPEC-tasks §8, T41), like a conversation: the oldest on top.
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import type { CommentPage } from '../../../shared/tasks/comment.ts';
import { Remarks } from '../../components/Remarks.tsx';
import type { RemarkList } from '../../components/remark-list.ts';
import { api } from '../../lib/api.ts';

async function load(path: string, before?: string): Promise<RemarkList> {
  const query = before === undefined ? '' : `?before=${encodeURIComponent(before)}`;
  const { comments, next } = await api.get<CommentPage>(`${path}${query}`);
  return { items: comments, next };
}

interface TaskCommentsProps {
  /** The task's API address. */
  path: string;
  /** Whether it's in a project, which decides who can read them. */
  inProject: boolean;
  /** Whether that project is archived. */
  archived: boolean;
  /** Whether the reader may delete anyone's comment. */
  canManage: boolean;
  /** Set once the task is deleted. */
  letGo: RefObject<boolean>;
  onSessionEnded: () => void;
  /** The task was deleted meanwhile, or is out of reach. */
  onGone: () => void;
}

export function TaskComments({ path, inProject, ...rest }: TaskCommentsProps) {
  const { t } = useTranslation();
  // Opening the task again from the bell, while it's already open, shows the comment it's about.
  const { key } = useLocation();
  return (
    <Remarks
      of="tasks.comments"
      first="oldest"
      path={`${path}/comments`}
      load={load}
      refresh={key}
      archivedCode="PROJECT_ARCHIVED"
      hint={inProject ? t('projects.form.descriptionHint') : t('tasks.form.hintWithout')}
      {...rest}
    />
  );
}
