// Choosing one of the company's customers in a form (SPEC-tasks §13, T38): type to search, then pick.
// The one chosen is a chip that can be taken off, so what's saved is always what's shown.
// - It's a combobox with a list, after the ARIA pattern: the arrows move, Enter picks, Escape closes.
// - The search goes in the request's body, as on the customer list, never in an address (LOG-2).
// - Archived customers aren't offered. One who was archived after being chosen stays, marked.
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CustomerPage } from '../../../shared/customers/customer.ts';
import { describedBy, Messages } from '../../components/ui/fields.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';

const searchDelayMs = 250;
/** Few enough to look through at a glance: typing more finds the others. */
const maxOffered = 8;

export interface ChosenCustomer {
  id: string;
  name: string;
  archived: boolean;
}

interface Found extends Pick<CustomerPage, 'items' | 'total'> {
  search: string;
}

interface CustomerPickerProps {
  id: string;
  apiBase: string;
  label: string;
  hint?: ReactNode;
  error: string | undefined;
  customer: ChosenCustomer | null;
  /** What's typed while nobody is chosen yet. */
  typed: string;
  onChange: (change: { customer: ChosenCustomer | null; typed: string }) => void;
}

export function CustomerPicker({
  id,
  apiBase,
  label,
  hint,
  error,
  customer,
  typed,
  onChange,
}: CustomerPickerProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const [open, setOpen] = useState(false);
  /** The last answer, and the search it answers. */
  const [found, setFound] = useState<Found | 'failed' | undefined>();
  /** Which offered customer the arrows are on. */
  const [active, setActive] = useState(0);
  // Choosing takes the input away and removing takes the chip: the other gets the focus.
  const moveFocus = useRef(false);

  const search = typed.trim();
  useEffect(() => {
    if (!open) return;
    let current = true;
    const timer = window.setTimeout(
      () => {
        api
          .post<CustomerPage>(`${apiBase}/customers/search`, {
            search,
            tag: null,
            kind: null,
            archived: false,
            sort: 'name',
            direction: 'asc',
            language,
            page: 1,
          })
          .then((page) => {
            if (!current) return;
            setFound({ search, items: page.items, total: page.total });
            setActive(0);
          })
          // A session that has ended shows itself when the form is saved.
          .catch(() => {
            if (current) setFound('failed');
          });
      },
      search === '' ? 0 : searchDelayMs,
    );
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, search, language, apiBase]);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    document.getElementById(id)?.focus();
  }, [customer, id]);

  const offered = found === undefined || found === 'failed' ? [] : found.items.slice(0, maxOffered);
  const listed = open && offered.length > 0;
  const optionId = (index: number) => `${id}-option-${index}`;

  useEffect(() => {
    if (listed)
      document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [listed, active, id]);

  function choose(index: number): void {
    const chosen = offered[index];
    if (chosen === undefined) return;
    moveFocus.current = true;
    setOpen(false);
    setFound(undefined);
    onChange({ customer: { id: chosen.id, name: chosen.name, archived: false }, typed: '' });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) setOpen(true);
      else if (offered.length > 0) {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActive((active + step + offered.length) % offered.length);
      }
    } else if (event.key === 'Enter' && open) {
      // Enter picks from the list while it's open, and saves the form otherwise. While the list is
      // still the one from before, it picks nobody: that customer isn't the one just typed.
      event.preventDefault();
      if (found !== undefined && found !== 'failed' && found.search === search) choose(active);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    }
  }

  const described = describedBy(id, hint !== undefined, error !== undefined);
  let note = '';
  if (open && found === undefined) note = t('customers.picker.searching');
  else if (open && found === 'failed') note = t('customers.picker.failed');
  else if (open && offered.length === 0) {
    note = search === '' ? t('customers.picker.nobody') : t('customers.picker.none');
  } else if (listed && found !== undefined && found !== 'failed' && found.total > maxOffered) {
    note = t('customers.picker.more');
  }

  return (
    <div className="field field-wide">
      {customer !== null ? (
        // No <label> here: a click on it would press the button that takes the customer off.
        <span id={`${id}-label`} className="field-label">
          {label}
        </span>
      ) : (
        <label className="field-label" htmlFor={id}>
          {label}
        </label>
      )}
      {customer !== null ? (
        <div className="tag-list" role="group" aria-labelledby={`${id}-label`}>
          <span className="member-tag tag-chip picker-chosen">
            <bdi>{customer.name}</bdi>
            {customer.archived && <span className="picker-note">{t('customers.archived')}</span>}
            <IconButton
              id={id}
              className="tag-remove"
              label={t('customers.picker.remove', { name: customer.name })}
              aria-describedby={described}
              onClick={() => {
                moveFocus.current = true;
                onChange({ customer: null, typed: '' });
              }}
            >
              <X className="size-3.5" aria-hidden="true" />
            </IconButton>
          </span>
        </div>
      ) : (
        <div
          className="picker"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
          }}
        >
          <input
            id={id}
            className="input"
            type="text"
            role="combobox"
            dir={typed === '' ? undefined : 'auto'}
            aria-autocomplete="list"
            aria-expanded={listed}
            aria-controls={listed ? `${id}-list` : undefined}
            aria-activedescendant={listed ? optionId(active) : undefined}
            aria-invalid={error !== undefined}
            aria-describedby={described}
            autoComplete="off"
            spellCheck={false}
            maxLength={100}
            placeholder={t('customers.list.searchHint')}
            value={typed}
            onClick={() => setOpen(true)}
            onChange={(event) => {
              setOpen(true);
              onChange({ customer: null, typed: event.target.value });
            }}
            onKeyDown={onKeyDown}
          />
          {(listed || note !== '') && (
            <div className="picker-popup">
              {listed && (
                <ul id={`${id}-list`} role="listbox" aria-label={label} className="picker-list">
                  {offered.map((one, index) => {
                    const detail = one.contactPerson ?? one.city;
                    return (
                      <li
                        key={one.id}
                        id={optionId(index)}
                        role="option"
                        aria-selected={index === active}
                        className="picker-option"
                        // The input keeps the focus, so the list doesn't close under the pointer.
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseMove={() => setActive(index)}
                        onClick={() => choose(index)}
                      >
                        <span className="picker-name">
                          <bdi>{one.name}</bdi>
                        </span>
                        {detail !== null && (
                          <span className="customers-sub">
                            <bdi>{detail}</bdi>
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {note !== '' && <p className="picker-status">{note}</p>}
            </div>
          )}
        </div>
      )}
      <p className="visually-hidden" role="status">
        {listed && found !== undefined && found !== 'failed'
          ? `${t('customers.list.total', { total: found.total })}. ${note}`
          : note}
      </p>
      <Messages id={id} hint={hint} error={error} />
    </div>
  );
}
