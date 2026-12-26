// The search field above a list (customers T32, quotes and invoices T42, expenses T50).
import { Search } from 'lucide-react';

/** What the server takes, for every list. */
const maxSearch = 100;

interface SearchFieldProps {
  id: string;
  label: string;
  /** What it looks in, inside the empty field. */
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}

export function SearchField({ id, label, placeholder, value, onChange }: SearchFieldProps) {
  return (
    <div className="customers-search">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="customers-search-box">
        <Search className="customers-search-icon" aria-hidden="true" />
        <input
          id={id}
          type="search"
          className="input"
          // An empty field follows the page, so the hint starts where the reader does.
          dir={value === '' ? undefined : 'auto'}
          autoComplete="off"
          spellCheck={false}
          maxLength={maxSearch}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </div>
  );
}
