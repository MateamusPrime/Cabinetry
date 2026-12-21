import { useId, useMemo, useState } from 'react';
import { clientLabel, clientSummary, searchClients, type Client } from '../domain/clients';
import { liveClients, useClients } from '../store/clients';

/**
 * A client name box that offers matching saved clients as you type.
 * Picking one links it; typing over the name unlinks it again.
 */
export function ClientPicker({
  name,
  onType,
  onPick,
  placeholder,
  label = 'Client',
}: {
  name: string;
  onType: (name: string) => void;
  onPick: (c: Client) => void;
  placeholder?: string;
  label?: string;
}) {
  const store = useClients((s) => s.clients);
  const clients = useMemo(() => liveClients(store), [store]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const matches = useMemo(() => (name.trim() ? searchClients(clients, name).slice(0, 6) : []), [clients, name]);
  const exact = matches.length === 1 && clientLabel(matches[0]).toLowerCase() === name.trim().toLowerCase();
  const showList = open && matches.length > 0 && !exact;

  const pick = (c: Client) => {
    onPick(c);
    setOpen(false);
  };

  return (
    <div className="combo">
      <input
        role="combobox"
        aria-label={label}
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        value={name}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => {
          onType(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!showList) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => (a + 1) % matches.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => (a <= 0 ? matches.length - 1 : a - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            pick(matches[active] ?? matches[0]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {showList && (
        <ul className="combo-list" role="listbox" id={listId} aria-label="Saved clients">
          {matches.map((c, i) => (
            <li
              key={c.id}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(c)}
            >
              <div>{clientLabel(c)}</div>
              {clientSummary(c) && <div className="combo-sub">{clientSummary(c)}</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
