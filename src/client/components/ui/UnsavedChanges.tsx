// Asks before leaving a form with unsaved changes (SPEC-customers §10): a link, the back button or
// another page inside the app opens the question, and closing or reloading the tab shows the
// browser's own. Going to the login page never asks: the session is over by then.
import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useBlocker } from 'react-router';

interface UnsavedChangesProps {
  /** Read when someone tries to leave, so a form that has just saved can let go at once. */
  unsaved: () => boolean;
}

export function UnsavedChanges({ unsaved }: UnsavedChangesProps) {
  const { t } = useTranslation();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname &&
      !nextLocation.pathname.endsWith('/login') &&
      unsaved(),
  );
  const asking = blocker.state === 'blocked';

  useEffect(() => {
    if (asking) dialog.current?.showModal();
    else dialog.current?.close();
  }, [asking]);

  useEffect(() => {
    const onLeave = (event: BeforeUnloadEvent) => {
      if (unsaved()) event.preventDefault();
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [unsaved]);

  return (
    <dialog
      ref={dialog}
      className="card question"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      // Escape means staying, the choice that loses nothing.
      onCancel={(event) => {
        event.preventDefault();
        blocker.reset?.();
      }}
    >
      <h2 id={`${id}-title`} className="members-card-title">
        {t('platform.unsaved.title')}
      </h2>
      <p id={`${id}-body`} className="members-card-intro">
        {t('platform.unsaved.body')}
      </p>
      <div className="button-row">
        <button type="button" className="button-primary" onClick={() => blocker.reset?.()}>
          {t('platform.unsaved.stay')}
        </button>
        <button type="button" className="button-secondary" onClick={() => blocker.proceed?.()}>
          {t('platform.unsaved.leave')}
        </button>
      </div>
    </dialog>
  );
}
