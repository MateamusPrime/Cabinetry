import { useState } from 'react';
import { formatAddress, isAddressEmpty } from '../domain/address';
import { clientLabel, clientSummary, makeClient } from '../domain/clients';
import { uid } from '../domain/defaults';
import { useClients } from '../store/clients';
import { useProject } from '../store/useProject';
import { AddressFields } from './AddressFields';
import { ClientPicker } from './ClientPicker';

/**
 * The open job's client and job site, in Settings › Project.
 *
 * The client box offers saved clients as you type. Picking one links the job
 * to that client; a new name can be saved as a client in one click.
 */
export function ProjectClientFields() {
  const project = useProject((s) => s.project);
  const update = useProject((s) => s.update);
  const store = useClients((s) => s.clients);
  const save = useClients((s) => s.save);
  const [error, setError] = useState<string | null>(null);

  const linked = project.clientId ? (store[project.clientId]?.data ?? null) : null;
  const siteEmpty = isAddressEmpty(project.address);
  const sameAddress = !!linked && formatAddress(linked.address) === formatAddress(project.address);

  return (
    <>
      <div className="field">
        <span>Client</span>
        <ClientPicker
          name={project.client}
          placeholder="Type a name, or pick a saved client"
          onType={(v) =>
            update((p) => {
              p.client = v;
              p.clientId = '';
            })
          }
          onPick={(c) =>
            update((p) => {
              p.client = c.name || c.company;
              p.clientId = c.id;
              // A job with no site yet is most likely at the client's address.
              if (isAddressEmpty(p.address)) p.address = { ...c.address };
            })
          }
        />
        {linked ? (
          <div className="field-hint">
            Saved client: {clientLabel(linked)}
            {clientSummary(linked) ? ` · ${clientSummary(linked)}` : ''}.{' '}
            <button
              className="link-button"
              onClick={() =>
                update((p) => {
                  p.clientId = '';
                })
              }
            >
              Unlink
            </button>
          </div>
        ) : project.clientId ? (
          <div className="field-hint">The saved client this job was linked to has been deleted.</div>
        ) : project.client.trim() ? (
          <div className="field-hint">
            Not a saved client yet.{' '}
            <button
              className="link-button"
              onClick={() => {
                const c = makeClient(uid(), { name: project.client.trim(), address: { ...project.address } });
                const failed = save(c);
                setError(failed);
                if (!failed)
                  update((p) => {
                    p.clientId = c.id;
                  });
              }}
            >
              Save {project.client.trim()} as a client
            </button>
            {siteEmpty ? '' : ', with this job’s address'}
          </div>
        ) : null}
        {error && <div className="alert bad">{error}</div>}
      </div>

      <div className="section-title">Job Site Address</div>
      {linked && !sameAddress && !isAddressEmpty(linked.address) && (
        <div className="field-hint" style={{ marginTop: -4, marginBottom: 8 }}>
          <button
            className="link-button"
            onClick={() =>
              update((p) => {
                p.address = { ...linked.address };
              })
            }
          >
            Use {clientLabel(linked)}’s address
          </button>{' '}
          ({formatAddress(linked.address)})
        </div>
      )}
      {project.addressNote && (
        <div className="alert warn">
          From the old single address box: <strong>{project.addressNote}</strong>. It could not be split into the
          fields below on its own, so check them, then{' '}
          <button
            className="link-button"
            onClick={() =>
              update((p) => {
                p.addressNote = '';
              })
            }
          >
            clear this note
          </button>
          .
        </div>
      )}
      <AddressFields
        label="Job site address"
        value={project.address}
        onChange={(a) =>
          update((p) => {
            p.address = a;
          })
        }
      />
    </>
  );
}
