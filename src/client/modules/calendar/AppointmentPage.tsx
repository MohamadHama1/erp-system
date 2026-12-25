// One appointment (SPEC-calendar §13, T47), at /c/<workspace>/calendar/<id>: when it is, who's on it,
// for which customer and where, and what stands in its way (§6).
// - Everyone in the company can read it. Owners and Managers can change it, and so can an Employee who
//   is the only one on it (§4). The server says which, and checks each action again (ADM-1).
import { ArrowLeft, Ellipsis, Pencil, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { Appointment } from '../../../shared/calendar/appointment.ts';
import { dayOf } from '../../../shared/calendar/period.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { NotLoaded, useLoaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { customerHref } from '../customers/paths.ts';
import { SwitchedOff } from '../tasks/ProjectTags.tsx';
import { lengthText, whenText } from './calendar-format.ts';
import { byName, queryOf } from './calendar-view.ts';
import { Clashes } from './Clashes.tsx';
import {
  appointmentHref,
  calendarHref,
  editAppointmentHref,
  type AppointmentState,
  type CalendarState,
} from './paths.ts';
import { ZoneNote } from './ZoneNote.tsx';

type Message = 'added' | 'saved' | 'failed';

export default function AppointmentPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { workspace = '', id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { list, done } = (location.state ?? {}) as AppointmentState;
  const path = `/api/c/${encodeURIComponent(workspace)}/appointments/${encodeURIComponent(id)}`;
  const { load, data: appointment, set, gone, retry, sessionEnded } = useLoaded<Appointment>(path);

  const [message, setMessage] = useState<Message | undefined>(done);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const messageBox = useRef<HTMLParagraphElement>(null);
  const question = useRef<HTMLHeadingElement>(null);
  const more = useRef<HTMLButtonElement>(null);

  const pageName = appointment?.title ?? t('platform.modules.calendar.title');
  useEffect(() => {
    document.title = `${pageName} · ${t('platform.app.name')}`;
  }, [pageName, t]);

  const kept: AppointmentState = list === undefined ? {} : { list };
  // "Saved" is said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (done === undefined) return;
    void navigate(location.pathname, {
      replace: true,
      state: (list === undefined ? {} : { list }) satisfies AppointmentState,
    });
  }, [done, list, location.pathname, navigate]);

  useEffect(() => {
    if (message !== undefined) messageBox.current?.focus();
  }, [message]);

  // Opened from a notification or a link, it goes back to the week the appointment is in.
  const backTo = calendarHref(
    workspace,
    list ??
      (appointment === undefined
        ? ''
        : queryOf({ view: 'week', day: dayOf(appointment.from), who: 'me' })),
  );
  const back = (
    <Link to={backTo} className="text-link privacy-back">
      <ArrowLeft className="button-icon" aria-hidden="true" />
      {t('calendar.back')}
    </Link>
  );
  if (appointment === undefined || load !== 'ready') {
    return <NotLoaded load={load} retry={retry} back={back} of="calendar" />;
  }
  const { title, people, customer, place, notes, conflicts, createdBy, updatedBy } = appointment;

  async function remove(): Promise<void> {
    if (busy) return;
    setMessage(undefined);
    setBusy(true);
    try {
      await api.delete(path);
      void navigate(backTo, { replace: true, state: { deleted: title } satisfies CalendarState });
    } catch (error) {
      setAsking(false);
      await refused(error);
    } finally {
      setBusy(false);
    }
  }

  async function refused(error: unknown): Promise<void> {
    if (error instanceof ApiError && error.status === 401) return sessionEnded();
    if (error instanceof ApiError && error.status === 404) return gone();
    if (error instanceof ApiError && error.status === 403) {
      // Someone else was put on it meanwhile, so it isn't theirs to delete: it shows as it is now.
      await api.get<Appointment>(path).then(set, () => undefined);
    }
    setMessage('failed');
  }

  const day = (iso: string) =>
    new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(new Date(iso));

  return (
    <div className="members-page customer-page">
      <div className="customer-header">
        <div className="customer-who">
          {back}
          <h2 className="members-title customer-title">
            <bdi>{title}</bdi>
          </h2>
        </div>
        {appointment.canChange && (
          <div className="customer-actions">
            <Link to={editAppointmentHref(workspace, id)} state={kept} className="button-secondary">
              <Pencil className="button-icon" aria-hidden="true" />
              {t('projects.detail.edit')}
            </Link>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton ref={more} label={t('calendar.detail.more', { title })}>
                  <Ellipsis className="size-5" aria-hidden="true" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                onCloseAutoFocus={(event) => {
                  // The question asked from the menu has the focus, not the menu's button.
                  if (question.current === null) return;
                  event.preventDefault();
                  question.current.focus();
                }}
              >
                <DropdownMenuItem
                  className="menu-item-danger"
                  onSelect={() => {
                    setMessage(undefined);
                    setAsking(true);
                  }}
                >
                  <Trash2 className="menu-item-icon" aria-hidden="true" />
                  {t('projects.detail.delete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {message !== undefined && (
        <p
          ref={messageBox}
          tabIndex={-1}
          className={message === 'failed' ? 'form-alert' : 'form-notice'}
          role={message === 'failed' ? 'alert' : 'status'}
        >
          {
            {
              added: t('calendar.detail.wasAdded', { title }),
              saved: t('projects.detail.wasSaved'),
              failed: t('projects.detail.actionFailed'),
            }[message]
          }
        </p>
      )}

      {asking && (
        <section
          className="card members-card project-question"
          aria-labelledby="appointment-delete"
        >
          <h3 id="appointment-delete" ref={question} tabIndex={-1} className="members-card-title">
            {t('tasks.detail.deleteTitle', { title })}
          </h3>
          <p className="members-card-intro">{t('calendar.detail.deleteBody')}</p>
          <div className="button-row">
            <button
              type="button"
              className="button-primary button-danger"
              aria-busy={busy}
              onClick={() => void remove()}
            >
              {busy ? t('projects.detail.deleting') : t('calendar.detail.deleteConfirm')}
            </button>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setAsking(false);
                more.current?.focus();
              }}
            >
              {t('projects.detail.keep')}
            </button>
          </div>
        </section>
      )}

      {conflicts.items.length > 0 && (
        <section className="calendar-warning" aria-labelledby="appointment-clashes">
          <h3 id="appointment-clashes" className="calendar-warning-title">
            <TriangleAlert className="button-icon" aria-hidden="true" />
            {t('calendar.detail.clashesTitle')}
          </h3>
          <Clashes
            conflicts={conflicts}
            period={appointment}
            hrefOf={(other) => appointmentHref(workspace, other)}
          />
        </section>
      )}

      <section className="card members-card" aria-labelledby="appointment-about">
        <h3 id="appointment-about" className="members-card-title">
          {t('calendar.detail.title')}
        </h3>
        <dl className="customer-details">
          <div className="customer-detail">
            <dt>{t('calendar.detail.when')}</dt>
            <dd>{whenText(appointment, language, t)}</dd>
          </div>
          <div className="customer-detail">
            <dt>{t('calendar.detail.length')}</dt>
            <dd>{lengthText(appointment.minutes, language)}</dd>
          </div>
          <div className="customer-detail">
            <dt>{t('calendar.detail.people')}</dt>
            <dd>
              <ul className="calendar-people">
                {byName(people, language).map((person) => (
                  <li key={person.id} className="staff-name">
                    <bdi>{person.name}</bdi>
                    {!person.active && <SwitchedOff />}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
          <div className="customer-detail">
            <dt>{t('calendar.detail.customer')}</dt>
            <dd>
              {customer === null ? (
                <span className="staff-empty">{t('calendar.detail.noCustomer')}</span>
              ) : (
                <Link className="customer-link" to={customerHref(workspace, customer.id)}>
                  <bdi>{customer.name}</bdi>
                </Link>
              )}
            </dd>
          </div>
          <div className="customer-detail">
            <dt>{t('calendar.detail.place')}</dt>
            <dd>
              {place === null ? (
                <span className="staff-empty">{t('calendar.detail.noPlace')}</span>
              ) : (
                <bdi>{place}</bdi>
              )}
            </dd>
          </div>
        </dl>
        <h4 className="calendar-notes-title">{t('calendar.detail.notes')}</h4>
        {notes === null ? (
          <p className="project-text staff-empty">{t('calendar.detail.noNotes')}</p>
        ) : (
          <p className="note-body project-text" dir="auto">
            {notes}
          </p>
        )}
        <p className="customer-dates">
          <span>
            {createdBy === null
              ? t('tasks.detail.createdByFormer', { date: day(appointment.createdAt) })
              : t('tasks.detail.createdBy', { name: createdBy, date: day(appointment.createdAt) })}
          </span>
          {appointment.updatedAt !== appointment.createdAt && (
            <span>
              {updatedBy === null
                ? t('tasks.detail.changedByFormer', { date: day(appointment.updatedAt) })
                : t('tasks.detail.changedBy', {
                    name: updatedBy,
                    date: day(appointment.updatedAt),
                  })}
            </span>
          )}
        </p>
        {!appointment.canChange && (
          <p className="calendar-read-only">{t('calendar.detail.readOnly')}</p>
        )}
      </section>
      <ZoneNote timeZone={appointment.timeZone} day={dayOf(appointment.from)} />
    </div>
  );
}
