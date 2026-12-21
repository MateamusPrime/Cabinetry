import { cityLine, cleanAddress, emptyAddress, formatAddress, matchesQuery, type PostalAddress } from './address';

/**
 * A client the shop works for. Kept apart from jobs so one client can have
 * many jobs, and so a new job for a past client starts with their details.
 */
export interface Client {
  id: string;
  name: string;
  company: string;
  phone: string;
  email: string;
  /** Where the client lives or gets mail. A job's site can differ. */
  address: PostalAddress;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export function makeClient(id: string, fields: Partial<Omit<Client, 'id'>> = {}): Client {
  const now = new Date().toISOString();
  return {
    id,
    name: fields.name ?? '',
    company: fields.company ?? '',
    phone: fields.phone ?? '',
    email: fields.email ?? '',
    address: cleanAddress(fields.address ?? emptyAddress()),
    notes: fields.notes ?? '',
    createdAt: fields.createdAt ?? now,
    updatedAt: fields.updatedAt ?? now,
  };
}

/** A stored client in the current shape, whatever an older copy left out. */
export function normalizeClient(c: Partial<Client> & { id: string }): Client {
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    id: c.id,
    name: s(c.name),
    company: s(c.company),
    phone: s(c.phone),
    email: s(c.email),
    address: cleanAddress(c.address),
    notes: s(c.notes),
    createdAt: s(c.createdAt) || s(c.updatedAt) || new Date(0).toISOString(),
    updatedAt: s(c.updatedAt) || s(c.createdAt) || new Date(0).toISOString(),
  };
}

/** Name first, then company, so "Miller" finds both. */
export const clientLabel = (c: Client) =>
  c.company && c.name ? `${c.name} (${c.company})` : c.name || c.company || 'Unnamed client';

/** The short line under a client's name in a list: "Tyler, TX · 903-555-0100". */
export const clientSummary = (c: Client) => [cityLine(c.address), c.phone, c.email].filter(Boolean).join(' · ');

/** Every field a search should look at. */
const searchText = (c: Client) =>
  [c.name, c.company, c.phone, c.phone.replace(/\D/g, ''), c.email, formatAddress(c.address), c.notes].join(' ');

/** Clients whose details hold every word of the query, sorted by name. */
export function searchClients(clients: Client[], query: string): Client[] {
  return clients
    .filter((c) => matchesQuery(searchText(c), query))
    .sort((a, b) => clientLabel(a).localeCompare(clientLabel(b), undefined, { sensitivity: 'base' }));
}
