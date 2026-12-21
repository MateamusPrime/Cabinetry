import { useMemo, useState } from 'react';
import { cityLine, emptyAddress, formatAddress } from '../domain/address';
import { clientLabel, makeClient, searchClients, type Client } from '../domain/clients';
import { uid } from '../domain/defaults';
import { liveClients, useClients } from '../store/clients';
import { useSync } from '../sync/useSync';
import { AddressFields } from './AddressFields';

/**
 * The client list: search it, add and edit clients, and start a job for one.
 * Works signed out (the list stays in this browser) and syncs when signed in.
 */
export function ClientsPanel({
  jobCounts,
  onStartJob,
}: {
  /** Saved jobs per client id. */
  jobCounts: Record<string, number>;
  onStartJob: (c: Client) => void;
}) {
  const store = useClients((s) => s.clients);
  const save = useClients((s) => s.save);
  const remove = useClients((s) => s.remove);
  const cloud = useClients((s) => s.cloud);
  const signedIn = useSync((s) => s.status !== 'off' && s.status !== 'signedOut');

  const clients = useMemo(() => liveClients(store), [store]);
  const [query, setQuery] = useState('');
  const shown = useMemo(() => searchClients(clients, query), [clients, query]);
  const [editing, setEditing] = useState<Client | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isNew = editing ? !store[editing.id]?.data : false;

  return (
    <div>
      {error && <div className="alert bad">{error}</div>}
      {signedIn && cloud === 'missing' && (
        <div className="alert warn">
          The sync server does not have the clients table yet, so clients stay in this browser for now. They go up
          to your account once the server is updated.
        </div>
      )}

      {editing ? (
        <div className="card" style={{ marginBottom: 16 }}>
          <h4>{isNew ? 'New client' : `Edit ${clientLabel(editing)}`}</h4>
          <div className="row">
            <label className="field">
              <span>Name</span>
              <input
                autoFocus
                value={editing.name}
                placeholder="Dave Miller"
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Company</span>
              <input
                value={editing.company}
                placeholder="Optional"
                onChange={(e) => setEditing({ ...editing, company: e.target.value })}
              />
            </label>
          </div>
          <div className="row">
            <label className="field">
              <span>Phone</span>
              <input
                type="tel"
                autoComplete="off"
                value={editing.phone}
                onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                autoComplete="off"
                value={editing.email}
                onChange={(e) => setEditing({ ...editing, email: e.target.value })}
              />
            </label>
          </div>
          <div className="section-title">Address</div>
          <AddressFields
            label="Client address"
            value={editing.address}
            onChange={(address) => setEditing({ ...editing, address })}
          />
          <label className="field">
            <span>Notes</span>
            <textarea
              rows={2}
              value={editing.notes}
              onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
            />
          </label>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button
              className="primary"
              style={{ flex: '0 0 auto' }}
              disabled={!editing.name.trim() && !editing.company.trim()}
              onClick={() => {
                const failed = save({ ...editing, name: editing.name.trim(), company: editing.company.trim() });
                setError(failed);
                if (!failed) setEditing(null);
              }}
            >
              Save client
            </button>
            <button className="ghost" style={{ flex: '0 0 auto' }} onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="row" style={{ alignItems: 'flex-end', marginBottom: 12 }}>
          <label className="field" style={{ marginBottom: 0 }}>
            <span>Search clients</span>
            <input
              type="search"
              value={query}
              placeholder="Name, phone, email, street, city or ZIP"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div style={{ flex: '0 0 auto' }}>
            <button className="primary" onClick={() => setEditing(makeClient(uid(), { address: emptyAddress() }))}>
              Add client
            </button>
          </div>
        </div>
      )}

      <div className="section-title">
        Clients ({query.trim() ? `${shown.length} of ${clients.length}` : clients.length})
      </div>
      {clients.length === 0 && (
        <div className="field-hint">
          No clients yet. Add one here, or type a name into a job's Client box in Settings and save it as a client.
        </div>
      )}
      {clients.length > 0 && shown.length === 0 && <div className="field-hint">No client matches that search.</div>}
      {shown.length > 0 && (
        <div className="scroll-x">
          <table aria-label="Clients">
            <thead>
              <tr>
                <th>Client</th>
                <th>Contact</th>
                <th>Address</th>
                <th className="num">Jobs</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id}>
                  <td>
                    {c.name || c.company}
                    {c.name && c.company && <div className="dim-text" style={{ fontSize: 11 }}>{c.company}</div>}
                  </td>
                  <td className="dim-text">
                    {c.phone && <div>{c.phone}</div>}
                    {c.email && <div>{c.email}</div>}
                    {!c.phone && !c.email && '—'}
                  </td>
                  <td className="dim-text" title={formatAddress(c.address)}>
                    {c.address.street && <div>{c.address.street}</div>}
                    {cityLine(c.address) || (!c.address.street && '—')}
                  </td>
                  <td className="num">{jobCounts[c.id] ?? 0}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="sm" onClick={() => onStartJob(c)}>New job</button>{' '}
                    <button className="sm ghost" onClick={() => setEditing({ ...c, address: { ...c.address } })}>
                      Edit
                    </button>{' '}
                    {confirmDelete === c.id ? (
                      <button
                        className="sm danger"
                        onClick={() => {
                          setError(remove(c.id));
                          setConfirmDelete(null);
                        }}
                      >
                        Really delete?
                      </button>
                    ) : (
                      <button
                        className="sm ghost"
                        title="Delete this client. Their jobs are kept."
                        onClick={() => setConfirmDelete(c.id)}
                      >
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
