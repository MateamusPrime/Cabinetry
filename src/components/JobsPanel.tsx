import { useMemo, useState } from 'react';
import { useProject } from '../store/useProject';
import { money } from '../domain/units';
import { useSync } from '../sync/useSync';
import { matchesQuery } from '../domain/address';
import type { Client } from '../domain/clients';
import { ClientPicker } from './ClientPicker';
import { ClientsPanel } from './ClientsPanel';

/**
 * The job library. Every project is a job you can come back to, which is the
 * difference between a design toy and something you run a business on.
 */
export function JobsPanel({ onClose }: { onClose: () => void }) {
  const project = useProject((s) => s.project);
  const saveJob = useProject((s) => s.saveJob);
  const listJobs = useProject((s) => s.listJobs);
  const openJob = useProject((s) => s.openJob);
  const deleteJob = useProject((s) => s.deleteJob);
  const newJob = useProject((s) => s.newJob);
  const duplicateJob = useProject((s) => s.duplicateJob);
  const exportJson = useProject((s) => s.exportJson);
  // A sync pull can change the library underneath the panel.
  const libraryVersion = useSync((s) => s.libraryVersion);
  const syncing = useSync((s) => s.status !== 'off' && s.status !== 'signedOut');

  // Bumping this re-reads localStorage after a mutation.
  const [tick, setTick] = useState(0);
  const [newName, setNewName] = useState('');
  const [newClient, setNewClient] = useState('');
  const [newClientPick, setNewClientPick] = useState<Client | null>(null);
  const [tab, setTab] = useState<'jobs' | 'clients'>('jobs');
  const [jobQuery, setJobQuery] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // Storage can refuse a write — usually a full quota. Never fail silently
  // here: the whole point of the library is that saved work stays saved.
  const [error, setError] = useState<string | null>(null);

  const jobs = useMemo(() => {
    void tick;
    void libraryVersion;
    return listJobs();
  }, [listJobs, tick, libraryVersion]);

  const refresh = () => setTick((t) => t + 1);

  const shownJobs = useMemo(
    () => jobs.filter((j) => matchesQuery(`${j.name} ${j.client} ${j.site}`, jobQuery)),
    [jobs, jobQuery],
  );
  const jobCounts = useMemo(() => {
    const n: Record<string, number> = {};
    for (const j of jobs) if (j.clientId) n[j.clientId] = (n[j.clientId] ?? 0) + 1;
    return n;
  }, [jobs]);

  const startJob = (name: string, client: string | Client) => {
    const failed = newJob(name, client);
    setError(failed);
    refresh();
    if (failed) return false;
    onClose();
    return true;
  };

  const saveCurrent = () => {
    setError(saveJob());
    refresh();
  };

  return (
    <div className="modal-scrim" onClick={onClose}>
      <div
        className="card modal"
        role="dialog"
        aria-modal="true"
        aria-label="Jobs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="between modal-head">
          <h2>Jobs</h2>
          <button className="ghost sm" onClick={onClose}>Close</button>
        </div>

        <div className="segmented" role="group" aria-label="Show" style={{ marginBottom: 14 }}>
          <button aria-pressed={tab === 'jobs'} onClick={() => setTab('jobs')}>Jobs</button>
          <button aria-pressed={tab === 'clients'} onClick={() => setTab('clients')}>Clients</button>
        </div>

        {error && <div className="alert bad">{error}</div>}

        {tab === 'clients' && (
          <ClientsPanel
            jobCounts={jobCounts}
            onStartJob={(c) => startJob(`${c.name || c.company} job`, c)}
          />
        )}

        {tab === 'jobs' && (
          <>

        <div className="alert info">
          Open job: <strong>{project.name}</strong>
          {project.client ? ` — ${project.client}` : ''}.{' '}
          {syncing ? (
            <>Changes save to your library and the cloud automatically.</>
          ) : (
            <>
              Changes save to this browser automatically, but use <em>Save to library</em> to keep a copy you
              can come back to.
            </>
          )}
        </div>

        <div className="row" style={{ marginBottom: 16 }}>
          <button className="primary" onClick={saveCurrent}>Save open job to library</button>
          <button
            onClick={() => {
              const blob = new Blob([exportJson()], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `${project.name.replace(/\W+/g, '-')}.cabinetry.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Export open job to a file
          </button>
        </div>

        <div className="section-title">Start a New Job</div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field">
            <span>Project name</span>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Miller Kitchen" />
          </label>
          <div className="field">
            <span>Client</span>
            <ClientPicker
              name={newClient}
              placeholder="Dave Miller"
              onType={(v) => {
                setNewClient(v);
                setNewClientPick(null);
              }}
              onPick={(c) => {
                setNewClient(c.name || c.company);
                setNewClientPick(c);
              }}
            />
          </div>
          <div style={{ flex: '0 0 auto', paddingBottom: 10 }}>
            <button
              disabled={!newName.trim()}
              onClick={() => {
                if (!startJob(newName.trim(), newClientPick ?? newClient.trim())) return;
                setNewName('');
                setNewClient('');
                setNewClientPick(null);
              }}
            >
              Create
            </button>
          </div>
        </div>
        <div className="field-hint" style={{ marginBottom: 14 }}>
          The job you have open is saved to the library first, so nothing is lost.
          {newClientPick && ' The new job takes the saved client’s address as its job site.'}
        </div>

        <div className="section-title">Saved Jobs ({jobs.length})</div>
        {jobs.length > 0 && (
          <label className="field">
            <span>Search jobs</span>
            <input
              type="search"
              value={jobQuery}
              placeholder="Job, client, street, city or ZIP"
              onChange={(e) => setJobQuery(e.target.value)}
            />
          </label>
        )}
        {jobs.length > 0 && shownJobs.length === 0 && <div className="field-hint">No saved job matches that search.</div>}
        {jobs.length === 0 && (
          <div className="field-hint">
            Nothing saved yet. Hit <em>Save open job to library</em> above and it will appear here.
          </div>
        )}

        {shownJobs.length > 0 && (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Client</th>
                  <th className="num">Cabinets</th>
                  <th className="num">Lin ft</th>
                  <th className="num">Quote</th>
                  <th>Saved</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shownJobs.map((j) => (
                  <tr key={j.id} style={j.id === project.id ? { background: 'var(--bg-4)' } : undefined}>
                    <td>
                      {j.name}
                      {j.id === project.id && <span className="chip" style={{ marginLeft: 6 }}>open</span>}
                    </td>
                    <td className="dim-text">
                      {j.client || '—'}
                      {j.site && <div style={{ fontSize: 11 }}>{j.site}</div>}
                    </td>
                    <td className="num">{j.cabinetCount}</td>
                    <td className="num">{j.linearFeet.toFixed(1)}</td>
                    <td className="num">{j.clientTotal > 0 ? money(j.clientTotal) : '—'}</td>
                    <td className="dim-text" style={{ fontSize: 11 }}>
                      {new Date(j.updatedAt).toLocaleDateString()}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button
                        className="sm"
                        disabled={j.id === project.id}
                        onClick={() => {
                          const failed = openJob(j.id);
                          setError(failed);
                          refresh();
                          if (!failed) onClose();
                        }}
                      >
                        Open
                      </button>{' '}
                      <button
                        className="sm ghost"
                        onClick={() => {
                          setError(duplicateJob(j.id));
                          refresh();
                        }}
                      >
                        Copy
                      </button>{' '}
                      {confirmDelete === j.id ? (
                        <button
                          className="sm danger"
                          onClick={() => {
                            setError(deleteJob(j.id));
                            setConfirmDelete(null);
                            refresh();
                          }}
                        >
                          Really delete?
                        </button>
                      ) : (
                        <button
                          className="sm ghost"
                          disabled={j.id === project.id}
                          title={j.id === project.id ? 'Close this job before deleting it' : 'Delete'}
                          onClick={() => setConfirmDelete(j.id)}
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
          </>
        )}
      </div>
    </div>
  );
}
