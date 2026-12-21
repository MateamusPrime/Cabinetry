import { useState } from 'react';
import type { Cabinet } from '../domain/types';
import { describeLibraryCabinet, libraryKey, makeLibraryCabinet, type LibraryCabinet } from '../domain/cabinetLibrary';
import { liveLibrary, useCabinetLibrary } from '../store/cabinetLibrary';
import { useProject } from '../store/useProject';
import { useSync } from '../sync/useSync';

/**
 * My cabinets: save a cabinet once and add it to any job. The pieces here are
 * the save button in the cabinet panel, the list in the Add a Cabinet column,
 * and the card that opens the part-by-part designer.
 */

/** The saved cabinets, by name. */
export function useMyCabinets(): LibraryCabinet[] {
  const items = useCabinetLibrary((s) => s.items);
  return liveLibrary(items);
}

/** Where My cabinets are kept, in a few words. */
function useWhereSaved(): string {
  const cloud = useCabinetLibrary((s) => s.cloud);
  const signedIn = useSync((s) => s.status !== 'off' && s.status !== 'signedOut');
  if (cloud === 'synced') return 'Saved to your account, so it shows on every device you sign in on.';
  if (cloud === 'missing') return 'Saved in this browser. Your account will carry it once the server has the saved cabinets table.';
  if (signedIn) return 'Saved in this browser, and sent to your account on the next sync.';
  return 'Saved in this browser. Sign in to have it on your other devices too.';
}

/** "Save to My cabinets" in the cabinet panel. */
export function SaveToMyCabinets({ cabinet }: { cabinet: Cabinet }) {
  const save = useCabinetLibrary((s) => s.save);
  const mine = useMyCabinets();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const where = useWhereSaved();
  const existing = mine.find((m) => m.name.toLowerCase() === name.trim().toLowerCase());

  if (!open) {
    return (
      <div>
        <button
          className="sm"
          onClick={() => {
            setName(cabinet.name.replace(/ \d+$/, ''));
            setMessage(null);
            setOpen(true);
          }}
        >
          Save to My cabinets
        </button>
        {message && <div className="field-hint">{message}</div>}
      </div>
    );
  }

  const doSave = (replace: LibraryCabinet | undefined) => {
    const item = makeLibraryCabinet(cabinet, name);
    const failed = save(replace ? { ...item, id: replace.id, createdAt: replace.createdAt } : item);
    if (failed) {
      setMessage(failed);
      return;
    }
    setOpen(false);
    setMessage(`"${item.name}" is in My cabinets, at the top of the Add a Cabinet list. ${where}`);
  };

  return (
    <div className="card" style={{ padding: 10 }}>
      <label className="field-hint" htmlFor={`lib-name-${cabinet.id}`}>
        Name it for the add list
      </label>
      <input
        id={`lib-name-${cabinet.id}`}
        value={name}
        autoFocus
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && name.trim() && !existing) doSave(undefined);
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      <div className="field-hint">
        Keeps its size, doors, drawers, shelves, materials and joinery{cabinet.design ? ', and every hand-built part' : ''}. Not
        where it sits in this job.
      </div>
      {existing && (
        <div className="field-hint">You already have a cabinet called "{existing.name}". Replace it, or pick another name.</div>
      )}
      <div className="row" style={{ marginTop: 6 }}>
        {existing ? (
          <button className="primary sm" onClick={() => doSave(existing)}>
            Replace "{existing.name}"
          </button>
        ) : (
          <button className="primary sm" disabled={!name.trim()} onClick={() => doSave(undefined)}>
            Save
          </button>
        )}
        <button className="sm ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** The designer's way in, in the cabinet panel. */
export function DesignCard({ cabinet }: { cabinet: Cabinet }) {
  const setView = useProject((s) => s.setView);
  const convert = useProject((s) => s.convertToDesign);
  const dropDesign = useProject((s) => s.dropDesign);
  const [note, setNote] = useState<string | null>(null);
  if (cabinet.type === 'filler') return null;

  if (cabinet.design) {
    return (
      <div className="card" style={{ padding: 10 }}>
        <div className="between">
          <strong>Built part by part</strong>
          <span className="field-hint" style={{ margin: 0 }}>
            {cabinet.design.parts.length} parts
          </span>
        </div>
        <div className="field-hint">
          Its cut list, drawing and estimate come from the parts you placed. The size boxes below stretch them.
        </div>
        <div className="row" style={{ marginTop: 6 }}>
          <button className="primary sm" onClick={() => setView('designer')}>
            Open the designer
          </button>
          <button
            className="sm ghost"
            title="Build it from the doors, drawers and shelves settings again. Undo brings the parts back."
            onClick={() => dropDesign(cabinet.id)}
          >
            Use the settings instead
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <button
        className="sm"
        title="Turns this cabinet into its separate parts, which you can then move, resize, add to or delete in 3D."
        onClick={() => {
          const skipped = convert(cabinet.id);
          if (skipped.length) setNote(`Left out: ${skipped.join(', ')}.`);
          setView('designer');
        }}
      >
        Design it part by part
      </button>
      {note && <div className="field-hint">{note}</div>}
    </div>
  );
}

/** My cabinets at the top of the Add a Cabinet column. */
export function MyCabinetsSection({
  canAdd,
  onAdd,
  filter,
}: {
  canAdd: (key: string) => boolean;
  onAdd: (key: string) => void;
  filter: string;
}) {
  const mine = useMyCabinets().filter((m) => filter === 'all' || m.type === filter);
  const rename = useCabinetLibrary((s) => s.rename);
  const remove = useCabinetLibrary((s) => s.remove);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);

  if (mine.length === 0) {
    return (
      <div className="field-hint" style={{ marginBottom: 8 }}>
        <strong>My cabinets</strong>: none yet. Pick a cabinet and use Save to My cabinets in its panel to reuse it on any
        job.
      </div>
    );
  }

  return (
    <div style={{ marginBottom: 10 }}>
      <div className="field-hint" style={{ marginBottom: 4 }}>
        <strong>My cabinets</strong>
      </div>
      <div className="preset-list">
        {mine.map((m) => {
          const key = libraryKey(m.id);
          if (editing === m.id) {
            return (
              <div key={m.id} className="card" style={{ padding: 8 }}>
                <input
                  aria-label="New name"
                  value={draft}
                  autoFocus
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      rename(m.id, draft);
                      setEditing(null);
                    }
                    if (e.key === 'Escape') setEditing(null);
                  }}
                />
                <div className="row" style={{ marginTop: 6 }}>
                  <button
                    className="primary sm"
                    onClick={() => {
                      rename(m.id, draft);
                      setEditing(null);
                    }}
                  >
                    Rename
                  </button>
                  <button className="sm ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            );
          }
          return (
            <div key={m.id} className="my-cabinet">
              <button
                className="preset-btn"
                disabled={!canAdd(key)}
                title={canAdd(key) ? undefined : 'Pick a cabinet in the same run first'}
                onClick={() => onAdd(key)}
              >
                {m.name}
                <small>
                  {m.type[0].toUpperCase() + m.type.slice(1)}: {describeLibraryCabinet(m)}
                </small>
              </button>
              {confirm === m.id ? (
                <div className="row" style={{ marginTop: 4 }}>
                  <button
                    className="danger sm"
                    onClick={() => {
                      remove(m.id);
                      setConfirm(null);
                    }}
                  >
                    Delete "{m.name}"
                  </button>
                  <button className="sm ghost" onClick={() => setConfirm(null)}>
                    Keep it
                  </button>
                </div>
              ) : (
                <div className="my-cabinet-actions">
                  <button
                    className="sm ghost"
                    onClick={() => {
                      setDraft(m.name);
                      setEditing(m.id);
                    }}
                  >
                    Rename
                  </button>
                  <button className="sm ghost" onClick={() => setConfirm(m.id)}>
                    Delete
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="field-hint" style={{ marginTop: 4 }}>
        Deleting one here leaves every cabinet already placed in a job as it is.
      </div>
    </div>
  );
}
