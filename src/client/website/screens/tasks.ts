// Tasks and projects: a project board in three columns (SPEC-website §3.2).
import { h } from '../dom.ts';
import type { MessageKey } from '../i18n.ts';
import { demoOf, shell, type ScreenContext } from './shell.ts';

export function tasksScreen(ctx: ScreenContext): HTMLElement {
  const { t } = ctx;
  const demo = demoOf(ctx);
  const task = (title: MessageKey, who: string, priority?: 'high' | 'urgent') =>
    h(
      'div',
      { className: 'task' },
      t(title),
      h('small', {}, who),
      priority
        ? h('em', { className: `prio prio--${priority}` }, t(`screen.tasks.${priority}`))
        : null,
    );
  const lane = (title: MessageKey, ...tasks: HTMLElement[]) =>
    h('div', { className: 'lane' }, h('h3', {}, t(title)), tasks);

  return shell(
    ctx,
    t('screen.tasks.title'),
    h(
      'div',
      { className: 'board' },
      lane(
        'screen.tasks.todo',
        task('screen.tasks.agenda', demo.manager, 'high'),
        task('screen.tasks.assets', demo.employee),
      ),
      lane(
        'screen.tasks.doing',
        task('screen.tasks.audit', demo.bookkeeper, 'urgent'),
        task('screen.tasks.plan', demo.manager),
        task('screen.tasks.brief', demo.employee),
      ),
      lane(
        'screen.tasks.done',
        task('screen.tasks.kickoff', demo.owner),
        task('screen.tasks.contract', demo.owner),
      ),
    ),
    1,
  );
}
