// The form's tags (SPEC-customers §4): each is a chip that can be taken off, and Enter, a comma or
// the button adds what's typed. The company's own tags are offered while typing, with how many
// customers have each.
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CustomerTag, CustomerTags } from '../../../shared/customers/customer.ts';
import { describedBy, Messages } from '../../components/ui/fields.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { api } from '../../lib/api.ts';
import { addTags, type TagProblem } from './draft.ts';

interface TagsFieldProps {
  id: string;
  apiBase: string;
  tags: readonly string[];
  typed: string;
  error: string | undefined;
  onChange: (change: { tags: readonly string[]; typedTag: string }) => void;
  onProblem: (problem: TagProblem) => void;
}

export function TagsField({
  id,
  apiBase,
  tags,
  typed,
  error,
  onChange,
  onProblem,
}: TagsFieldProps) {
  const { t } = useTranslation();
  const [known, setKnown] = useState<readonly CustomerTag[]>([]);
  const input = useRef<HTMLInputElement>(null);

  // Only suggestions: without them, tags are typed out.
  useEffect(() => {
    api
      .get<CustomerTags>(`${apiBase}/customers/tags`)
      .then((found) => setKnown(found.tags))
      .catch(() => undefined);
  }, [apiBase]);

  function add(text: string): void {
    const added = addTags(tags, text);
    if (added.problem !== undefined) {
      onChange({ tags, typedTag: text });
      onProblem(added.problem);
    } else onChange({ tags: added.tags, typedTag: '' });
  }

  return (
    <div className="field field-wide">
      <label className="field-label" htmlFor={id}>
        {t('customers.form.tags')}
      </label>
      {tags.length > 0 && (
        <ul className="tag-list" aria-label={t('customers.form.tags')}>
          {tags.map((tag) => (
            <li key={tag} className="member-tag tag-chip">
              <bdi>{tag}</bdi>
              <IconButton
                className="tag-remove"
                label={t('customers.form.removeTag', { tag })}
                onClick={() => {
                  onChange({ tags: tags.filter((other) => other !== tag), typedTag: typed });
                  input.current?.focus();
                }}
              >
                <X className="size-3.5" aria-hidden="true" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <div className="tag-entry">
        <input
          ref={input}
          id={id}
          className="input"
          dir="auto"
          list={`${id}-known`}
          autoComplete="off"
          enterKeyHint="done"
          value={typed}
          aria-invalid={error !== undefined}
          aria-describedby={describedBy(id, true, error !== undefined)}
          onChange={(event) => {
            const { value } = event.target;
            if (/[,،]/.test(value)) add(value);
            else onChange({ tags, typedTag: value });
          }}
          onKeyDown={(event) => {
            // With an empty field, Enter saves the form as in every other field.
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || typed.trim() === '') {
              return;
            }
            event.preventDefault();
            add(typed);
          }}
        />
        <button type="button" className="button-secondary" onClick={() => add(typed)}>
          {t('customers.form.addTag')}
        </button>
      </div>
      <datalist id={`${id}-known`}>
        {known.map(({ tag, active, archived }) => (
          <option key={tag} value={tag}>
            {t('customers.form.tagUse', { count: active + archived })}
          </option>
        ))}
      </datalist>
      <Messages id={id} hint={t('customers.form.tagsHint')} error={error} />
    </div>
  );
}
