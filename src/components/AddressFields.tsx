import { useEffect, useId, useRef, useState } from 'react';
import { cleanAddress, stateCode, type PostalAddress } from '../domain/address';
import { geoapifyKey } from '../sync/config';

/**
 * An address as separate fields, with one search box above them that fills
 * them in. Type a line, pick the match, and street, city, state and ZIP fill
 * themselves; any field can still be fixed by hand.
 *
 * The search box needs an address lookup key in the build (VITE_GEOAPIFY_KEY).
 * Without one it is not shown at all and the fields work on their own.
 */
export function AddressFields({
  value,
  onChange,
  label = 'Address',
  apiKey = geoapifyKey(),
}: {
  value: PostalAddress;
  onChange: (a: PostalAddress) => void;
  label?: string;
  apiKey?: string | null;
}) {
  const set = (patch: Partial<PostalAddress>) => onChange({ ...value, ...patch });
  const id = useId();

  return (
    <div className="address-fields" role="group" aria-label={label}>
      {apiKey && (
        <AddressSearch
          apiKey={apiKey}
          label={`Search for the ${label.toLowerCase()}`}
          onPick={(a) => onChange({ ...a, unit: a.unit || value.unit })}
        />
      )}
      <label className="field">
        <span>Street</span>
        <input
          id={`${id}-street`}
          value={value.street}
          autoComplete="address-line1"
          placeholder="123 Main St"
          onChange={(e) => set({ street: e.target.value })}
        />
      </label>
      <div className="row">
        <label className="field" style={{ flex: '0 0 30%' }}>
          <span>Unit</span>
          <input
            value={value.unit}
            autoComplete="address-line2"
            placeholder="Apt, suite"
            onChange={(e) => set({ unit: e.target.value })}
          />
        </label>
        <label className="field">
          <span>City</span>
          <input
            value={value.city}
            autoComplete="address-level2"
            onChange={(e) => set({ city: e.target.value })}
          />
        </label>
      </div>
      <div className="row">
        <label className="field">
          <span>State</span>
          <input
            value={value.state}
            autoComplete="address-level1"
            placeholder="TX"
            onChange={(e) => set({ state: e.target.value })}
            onBlur={() => {
              const code = stateCode(value.state);
              if (code !== value.state) set({ state: code });
            }}
          />
        </label>
        <label className="field">
          <span>ZIP</span>
          <input
            value={value.zip}
            autoComplete="postal-code"
            inputMode="numeric"
            onChange={(e) => set({ zip: e.target.value })}
          />
        </label>
      </div>
    </div>
  );
}

/** How long typing has to pause before a lookup goes out. */
export const SEARCH_DELAY_MS = 300;
const MIN_CHARS = 3;

interface Suggestion {
  key: string;
  label: string;
  address: PostalAddress;
}

/** One result from Geoapify's autocomplete, in `format=json`. */
interface GeoapifyResult {
  place_id?: string;
  formatted?: string;
  address_line1?: string;
  housenumber?: string;
  street?: string;
  city?: string;
  town?: string;
  village?: string;
  hamlet?: string;
  suburb?: string;
  state?: string;
  state_code?: string;
  postcode?: string;
  result_type?: string;
}

export function toSuggestion(r: GeoapifyResult, i: number): Suggestion {
  const street = [r.housenumber, r.street].filter(Boolean).join(' ') || (r.street ? r.street : '');
  const address = cleanAddress({
    street: street || (r.result_type === 'building' || r.result_type === 'amenity' ? (r.address_line1 ?? '') : ''),
    unit: '',
    city: r.city ?? r.town ?? r.village ?? r.hamlet ?? r.suburb ?? '',
    state: r.state_code ? r.state_code.toUpperCase() : stateCode(r.state ?? ''),
    zip: r.postcode ?? '',
  });
  return { key: r.place_id ?? `${i}-${r.formatted}`, label: r.formatted ?? r.address_line1 ?? street, address };
}

export function AddressSearch({
  apiKey,
  label,
  onPick,
  fetchImpl,
}: {
  apiKey: string;
  label: string;
  onPick: (a: PostalAddress) => void;
  fetchImpl?: typeof fetch;
}) {
  const [text, setText] = useState('');
  const [results, setResults] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [trouble, setTrouble] = useState<string | null>(null);
  const listId = useId();
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const q = text.trim();
    if (q.length < MIN_CHARS) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      abort.current?.abort();
      const ctl = new AbortController();
      abort.current = ctl;
      const url =
        'https://api.geoapify.com/v1/geocode/autocomplete' +
        `?text=${encodeURIComponent(q)}&filter=countrycode:us&lang=en&limit=5&format=json&apiKey=${encodeURIComponent(apiKey)}`;
      (fetchImpl ?? globalThis.fetch)(url, { signal: ctl.signal })
        .then(async (res) => {
          if (!res.ok) {
            setTrouble(
              res.status === 401 || res.status === 403
                ? 'Address search turned down this site’s key. Type the address into the fields below.'
                : 'Address search is not answering right now. Type the address into the fields below.',
            );
            setResults([]);
            return;
          }
          const body = (await res.json()) as { results?: GeoapifyResult[] };
          const found = (body.results ?? []).map(toSuggestion).filter((s) => s.label);
          setTrouble(null);
          setResults(found);
          setActive(found.length ? 0 : -1);
          setOpen(true);
        })
        .catch((e: Error) => {
          if (e.name === 'AbortError') return;
          setTrouble('Address search is not answering right now. Type the address into the fields below.');
        });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [text, apiKey, fetchImpl]);

  useEffect(() => () => abort.current?.abort(), []);

  const pick = (s: Suggestion) => {
    onPick(s.address);
    setText('');
    setResults([]);
    setOpen(false);
  };

  const showList = open && results.length > 0;

  return (
    <div className="field combo">
      <span>Find an address</span>
      <input
        type="search"
        role="combobox"
        aria-label={label}
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        value={text}
        placeholder="Start typing a street address"
        autoComplete="off"
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!showList) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => (a + 1) % results.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => (a <= 0 ? results.length - 1 : a - 1));
          } else if (e.key === 'Enter' && active >= 0) {
            e.preventDefault();
            pick(results[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {showList && (
        <ul className="combo-list" role="listbox" id={listId}>
          {results.map((s, i) => (
            <li
              key={s.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(s)}
            >
              {s.label}
            </li>
          ))}
          <li className="combo-credit" aria-hidden="true" onMouseDown={(e) => e.preventDefault()}>
            Powered by{' '}
            <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer" tabIndex={-1}>
              Geoapify
            </a>{' '}
            · ©{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" tabIndex={-1}>
              OpenStreetMap
            </a>{' '}
            contributors
          </li>
        </ul>
      )}
      {trouble ? (
        <div className="field-hint">{trouble}</div>
      ) : (
        <div className="field-hint">Pick a match to fill the fields below.</div>
      )}
    </div>
  );
}
