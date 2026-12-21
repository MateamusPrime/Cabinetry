/**
 * Postal addresses, kept as separate parts so they can be searched and sorted
 * by city, state or ZIP rather than living in one free-text box.
 *
 * The shapes are US-style (two-letter state, five or nine digit ZIP) because
 * that is where the shop works, but nothing here rejects other text: a part
 * that does not fit is kept as typed.
 */

export interface PostalAddress {
  /** House number and street: "123 Main St". */
  street: string;
  /** Apartment, suite, unit or lot: "Apt 4B". */
  unit: string;
  city: string;
  /** Two-letter state code where known: "TX". */
  state: string;
  zip: string;
}

export const emptyAddress = (): PostalAddress => ({ street: '', unit: '', city: '', state: '', zip: '' });

export const isAddressEmpty = (a: PostalAddress | null | undefined): boolean =>
  !a || !(a.street || a.unit || a.city || a.state || a.zip).trim();

/** Every part present as a trimmed string, whatever was stored. */
export function cleanAddress(a: Partial<PostalAddress> | null | undefined): PostalAddress {
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return {
    street: s(a?.street),
    unit: s(a?.unit),
    city: s(a?.city),
    state: s(a?.state),
    zip: s(a?.zip),
  };
}

/** "Tyler, TX 75701" — the city line, with whatever parts are filled in. */
export function cityLine(a: PostalAddress): string {
  const stateZip = [a.state, a.zip].filter(Boolean).join(' ');
  return [a.city, stateZip].filter(Boolean).join(', ');
}

/** "123 Main St, Apt 4" — the street line. */
export function streetLine(a: PostalAddress): string {
  return [a.street, a.unit].filter(Boolean).join(', ');
}

/** The address on one line: "123 Main St, Apt 4, Tyler, TX 75701". */
export function formatAddress(a: PostalAddress | null | undefined): string {
  if (!a) return '';
  return [streetLine(a), cityLine(a)].filter(Boolean).join(', ');
}

/** The address as the two lines of an envelope. Empty lines are left out. */
export function addressLines(a: PostalAddress | null | undefined): string[] {
  if (!a) return [];
  return [streetLine(a), cityLine(a)].filter(Boolean);
}

const STATES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO',
  connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC', florida: 'FL', georgia: 'GA',
  hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY',
  louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH',
  'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND',
  ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI',
  'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
  virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
  'puerto rico': 'PR',
};
const STATE_CODES = new Set(Object.values(STATES));

/** "Texas", "tx" or "TX" to "TX"; anything else comes back as typed. */
export function stateCode(s: string): string {
  const t = s.trim().replace(/\.$/, '');
  if (!t) return '';
  const up = t.toUpperCase();
  if (STATE_CODES.has(up)) return up;
  return STATES[t.toLowerCase()] ?? t;
}

const ZIP = /^\d{5}(?:-\d{4})?$/;
const UNIT = /^(?:apt|apartment|unit|ste|suite|lot|bldg|building|rm|room|fl|floor|#)\b\.?\s*\S*/i;

export interface ParsedAddress {
  address: PostalAddress;
  /**
   * True when every piece of the text found a place. False means some of it
   * was left over and the original text should be kept beside the result.
   */
  complete: boolean;
}

/**
 * Best-effort split of a one-line address typed into the old free-text box.
 *
 * Understands the common shapes: "123 Main St, Tyler, TX 75701",
 * "123 Main St Apt 4, Tyler TX", "Tyler, Texas". Anything it cannot place is
 * reported as incomplete so the caller can keep the original text.
 */
export function parseAddress(text: string): ParsedAddress {
  const out = emptyAddress();
  const raw = text.replace(/\s+/g, ' ').trim();
  if (!raw) return { address: out, complete: true };

  const parts = raw.split(/\s*[,\n]\s*/).filter(Boolean);
  // Drop a trailing country.
  if (parts.length > 1 && /^(usa|us|u\.s\.a?\.?|united states(?: of america)?)$/i.test(parts[parts.length - 1])) {
    parts.pop();
  }

  // The last part may hold "TX 75701", "Texas 75701", "75701" or "TX".
  let last = parts[parts.length - 1] ?? '';
  const zipMatch = last.match(/\s*(\d{5}(?:-\d{4})?)$/);
  if (zipMatch) {
    out.zip = zipMatch[1];
    last = last.slice(0, zipMatch.index).trim();
  }
  const tryState = (s: string) => {
    const code = stateCode(s);
    return STATE_CODES.has(code) ? code : null;
  };
  if (last) {
    const st = tryState(last);
    if (st) {
      out.state = st;
      last = '';
    } else {
      // "Tyler TX" or "Tyler New Mexico" in one part: split off a trailing state.
      const words = last.split(' ');
      for (const n of [2, 1]) {
        if (words.length <= n) continue;
        const st2 = tryState(words.slice(-n).join(' '));
        if (st2) {
          out.state = st2;
          last = words.slice(0, -n).join(' ');
          break;
        }
      }
    }
  }
  if (last) parts[parts.length - 1] = last;
  else parts.pop();

  // What is left: street, maybe a unit, then city last.
  if (parts.length === 0) return { address: out, complete: true };
  if (parts.length === 1) {
    // A single part is a city when the state or ZIP came with it and it has
    // no house number; otherwise it is a street.
    if ((out.state || out.zip) && !/^\d/.test(parts[0])) {
      out.city = parts[0];
      return { address: out, complete: true };
    }
    out.street = parts[0];
    // "123 Main St" is plainly a street. "Miller residence" may not be one,
    // so the original text is kept beside it.
    return { address: splitUnit(out), complete: /^\d/.test(parts[0]) };
  }

  out.city = parts.pop()!;
  out.street = parts.shift()!;
  if (parts.length === 1 && UNIT.test(parts[0])) {
    out.unit = parts[0];
    parts.pop();
  }
  const done = splitUnit(out);
  return { address: done, complete: parts.length === 0 && !!(done.city && (done.state || done.zip)) };
}

/** "123 Main St Apt 4" to street "123 Main St", unit "Apt 4". */
function splitUnit(a: PostalAddress): PostalAddress {
  if (a.unit || !a.street) return a;
  const m = a.street.match(/^(.*?)\s+((?:apt|apartment|unit|ste|suite|lot|#)\b\.?\s*\S+)$/i)
    ?? a.street.match(/^(.*?)\s+(#\s*\S+)$/);
  if (m && m[1].trim()) return { ...a, street: m[1].trim(), unit: m[2].trim() };
  return a;
}

export const isZip = (s: string) => ZIP.test(s.trim());

/** True when every word of the query is found somewhere in the text. */
export function matchesQuery(haystack: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const h = haystack.toLowerCase();
  return words.every((w) => h.includes(w));
}

/**
 * The address fields of a project saved by any build.
 *
 * Older builds kept one free-text `address` string. It is split into parts;
 * whatever the split could not place is kept, word for word, in `addressNote`
 * so nothing typed is ever lost.
 */
export function migrateAddress(input: { address?: unknown; addressNote?: unknown; clientId?: unknown }): {
  address: PostalAddress;
  addressNote: string;
  clientId: string;
} {
  const clientId = typeof input.clientId === 'string' ? input.clientId : '';
  const note = typeof input.addressNote === 'string' ? input.addressNote : '';
  if (typeof input.address === 'string') {
    const text = input.address.trim();
    const parsed = parseAddress(text);
    return { address: parsed.address, addressNote: parsed.complete ? note : text, clientId };
  }
  if (input.address && typeof input.address === 'object') {
    return { address: cleanAddress(input.address as Partial<PostalAddress>), addressNote: note, clientId };
  }
  return { address: emptyAddress(), addressNote: note, clientId };
}
