import { useMemo, useState } from 'react';
import { useProject } from '../store/useProject';
import { money } from '../domain/units';
import { useSync } from '../sync/useSync';
import { matchesQuery } from '../domain/address';
import type { Client } from '../domain/clients';
import { ClientPicker } from './ClientPicker';
import { ClientsPanel } from './ClientsPanel';
import { jobLimitMessage, useCan, usePlan } from '../plans/usePlan';
import { readJobs } from '../store/jobLibrary';

/**
 * The job library, as a page of its own. Every project is a job you can come
 * back to, which is the difference between a design toy and something you run
 * a business on.
 *
 * The list leads with the job you have open; picking a row shows that job's
 * client, site and figures beside the list, with its actions in one place.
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

  const showPrices = useCan('prices');
  usePlan((s) => s.plan); // the job limit below follows the plan

  // Bumping this re-reads localStorage after a mutation.
  const [tick, setTick] = useState(0);
  const [newName, setNewName] = useState('');
  const [newClient, setNewClient] = useState('');
  const [newClientPick, setNewClientPick] = useState<Client | null>(null);
  const [tab, setTab] = useState<'jobs' | 'clients'>('jobs');
  const [jobQuery, setJobQuery] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  // Storage can refuse a write — usually a full quota. Never fail silently
  // here: the whole point of the library is that saved work stays saved.
  const [error, setError] = useState<string | null>(null);

  const jobs = useMemo(() => {
    void tick;
    void libraryVersion;
    return listJobs();
  }, [listJobs, tick, libraryVersion]);

  const refresh = () => setTick((t) => t + 1);

  // On a plan that keeps only so many jobs: is there room for another, and is
  // the one on screen among those kept?
  const full = jobLimitMessage(readJobs());
  const openNotKept = jobLimitMessage(readJobs(), project.id);

  // The open job first, then the most recently saved.
  const shownJobs = useMemo(
    () =>
      jobs
        .filter((j) => matchesQuery(`${j.name} ${j.client} ${j.site}`, jobQuery))
        .sort((a, b) => Number(b.id === project.id) - Number(a.id === project.id) || b.updatedAt.localeCompare(a.updatedAt)),
    [jobs, jobQuery, project.id],
  );
  const current = shownJobs.find((j) => j.id === picked) ?? shownJobs[0] ?? null;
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

  const open = (id: string) => {
    const failed = openJob(id);
    setError(failed);
    refresh();
    if (!failed) onClose();
  };

  const exportOpen = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/\W+/g, '-')}.cabinetry.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="jobs-page">
      <div className="jobs-head">
        <button className="ghost sm back-link" onClick={onClose}>
          ← Back to {project.name}
        </button>
        <h2>Jobs</h2>
        <div className="segmented" role="group" aria-label="Show">
          <button aria-pressed={tab === 'jobs'} onClick={() => setTab('jobs')}>Jobs</button>
          <button aria-pressed={tab === 'clients'} onClick={() => setTab('clients')}>Clients</button>
        </div>
      </div>

      {error && <div className="alert bad">{error}</div>}
      {(openNotKept || full) && !error && (
        <div className="alert info" data-testid="job-limit">
          {openNotKept && <strong>{project.name} is not saved to your library. </strong>}
          {openNotKept ?? full}{' '}
          <button className="link-button" onClick={() => useProject.getState().setView('pricing')}>
            See plans
          </button>
        </div>
      )}

      {tab === 'clients' && (
        <div className="card">
          <ClientsPanel
            jobCounts={jobCounts}
            onStartJob={(c) => startJob(`${c.name || c.company} job`, c)}
          />
        </div>
      )}

      {tab === 'jobs' && (
        <div className="jobs-layout">
          <section className="card jobs-list" aria-label="Saved jobs">
            <div className="between" style={{ marginBottom: 10 }}>
              <h3>Saved jobs ({jobs.length})</h3>
              {jobs.length > 0 && (
                <input
                  type="search"
                  className="jobs-search"
                  aria-label="Search jobs"
                  value={jobQuery}
                  placeholder="Job, client, street, city or ZIP"
                  onChange={(e) => setJobQuery(e.target.value)}
                />
              )}
            </div>
            {jobs.length > 0 && shownJobs.length === 0 && (
              <div className="field-hint">No saved job matches that search.</div>
            )}
            {jobs.length === 0 && (
              <div className="field-hint">
                Nothing saved yet. Use <em>Save open job to library</em> and it will appear here.
              </div>
            )}
            {shownJobs.length > 0 && (
              <div className="scroll-x">
                <table className="jobs-table">
                  <thead>
                    <tr>
                      <th>Job</th>
                      <th>Client</th>
                      <th className="num">Cabinets</th>
                      <th className="num">Lin ft</th>
                      {showPrices && <th className="num">Quote</th>}
                      <th>Saved</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownJobs.map((j) => (
                      <tr
                        key={j.id}
                        className={j.id === current?.id ? 'picked' : undefined}
                        onClick={() => {
                          setPicked(j.id);
                          setConfirmDelete(null);
                        }}
                      >
                        <td>
                          <button className="row-pick" onClick={() => setPicked(j.id)}>
                            {j.name}
                          </button>
                          {j.id === project.id && <span className="chip" style={{ marginLeft: 6 }}>open</span>}
                        </td>
                        <td className="dim-text">
                          {j.client || '—'}
                          {j.site && <div style={{ fontSize: 12 }}>{j.site}</div>}
                        </td>
                        <td className="num">{j.cabinetCount}</td>
                        <td className="num">{j.linearFeet.toFixed(1)}</td>
                        {showPrices && <td className="num">{j.clientTotal > 0 ? money(j.clientTotal) : '—'}</td>}
                        <td className="dim-text">{new Date(j.updatedAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="jobs-side">
            {current && (
              <section className="card job-detail" aria-label="Selected job">
                <div className="field-hint" style={{ margin: 0 }}>
                  {current.id === project.id ? 'Open now' : 'Saved job'}
                </div>
                <h3 className="job-detail-name">{current.name}</h3>
                <div className="dim-text">
                  {[current.client, current.site].filter(Boolean).join(' · ') || 'No client yet'}
                </div>
                <div className="job-figures">
                  {showPrices && (
                    <div>
                      <b>{current.clientTotal > 0 ? money(current.clientTotal) : '—'}</b>
                      <span>quote</span>
                    </div>
                  )}
                  <div>
                    <b>{current.cabinetCount}</b>
                    <span>cabinets</span>
                  </div>
                  <div>
                    <b>{current.linearFeet.toFixed(1)}</b>
                    <span>lin ft</span>
                  </div>
                  <div>
                    <b>{new Date(current.updatedAt).toLocaleDateString()}</b>
                    <span>last saved</span>
                  </div>
                </div>
                <div className="row job-actions">
                  <button
                    className="primary"
                    disabled={current.id === project.id}
                    title={current.id === project.id ? 'This job is already open' : undefined}
                    onClick={() => open(current.id)}
                  >
                    Open
                  </button>
                  <button
                    onClick={() => {
                      setError(duplicateJob(current.id));
                      refresh();
                    }}
                  >
                    Copy
                  </button>
                  {confirmDelete === current.id ? (
                    <button
                      className="danger"
                      onClick={() => {
                        setError(deleteJob(current.id));
                        setConfirmDelete(null);
                        setPicked(null);
                        refresh();
                      }}
                    >
                      Really delete?
                    </button>
                  ) : (
                    <button
                      className="ghost"
                      // With no room for a second job there is no other one to switch
                      // to, so the open job can go and a blank one takes its place.
                      disabled={current.id === project.id && !full}
                      title={current.id === project.id && !full ? 'Close this job before deleting it' : 'Delete'}
                      onClick={() => setConfirmDelete(current.id)}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </section>
            )}

            <section className="card" aria-label="Start a new job">
              <h3>Start a new job</h3>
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
              <div className="field-hint">
                The job you have open is saved to the library first, so nothing is lost.
                {newClientPick && ' The new job takes the saved client’s address as its job site.'}
              </div>
            </section>

            <section className="card" aria-label="The open job">
              <h3>{project.name}</h3>
              <div className="field-hint" style={{ marginTop: 0 }}>
                {syncing ? (
                  <>Changes save to your library and the cloud automatically.</>
                ) : (
                  <>
                    Changes save to this browser automatically, but use <em>Save to library</em> to keep a copy you
                    can come back to.
                  </>
                )}
              </div>
              <div className="row">
                <button onClick={saveCurrent}>Save open job to library</button>
                <button className="ghost" onClick={exportOpen}>
                  Export open job to a file
                </button>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
