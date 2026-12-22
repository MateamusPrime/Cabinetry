// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { makeClient } from '../../domain/clients';
import { liveClients, readClients, useClients } from '../../store/clients';
import { useProject } from '../../store/useProject';
import { AddressFields, AddressSearch, SEARCH_DELAY_MS } from '../AddressFields';
import { JobsPanel } from '../JobsPanel';
import { ProjectClientFields } from '../ProjectClientFields';

/**
 * Client details and job addresses are what a quote is addressed to, so the
 * tests check that each box writes the part it says it does.
 */

const project = () => useProject.getState().project;
const tyler = { street: '1 Elm St', unit: '', city: 'Tyler', state: 'TX', zip: '75701' };

function field(container: HTMLElement, label: string): HTMLInputElement {
  const found = [...container.querySelectorAll('label.field')].find(
    (l) => l.querySelector('span')?.textContent === label,
  );
  if (!found) throw new Error(`no field labelled "${label}"`);
  return found.querySelector('input, textarea') as HTMLInputElement;
}

beforeEach(() => {
  localStorage.clear();
  useClients.setState({ clients: {}, cloud: 'local' });
  useProject.getState().newProject('Miller Kitchen');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('address fields', () => {
  it('write each part to its own field and tidy a typed state name', () => {
    const onChange = vi.fn();
    const { container } = render(
      <AddressFields value={{ ...tyler, state: 'texas' }} onChange={onChange} apiKey={null} />,
    );
    fireEvent.change(field(container, 'ZIP'), { target: { value: '75703' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...tyler, state: 'texas', zip: '75703' });
    fireEvent.blur(field(container, 'State'));
    expect(onChange).toHaveBeenLastCalledWith({ ...tyler, state: 'TX' });
  });

  it('show no search box until the build has a lookup key', () => {
    render(<AddressFields value={tyler} onChange={() => {}} apiKey={null} />);
    expect(screen.queryByRole('combobox')).toBeNull();
    cleanup();
    render(<AddressFields value={tyler} onChange={() => {}} apiKey="k" />);
    expect(screen.getByRole('combobox')).toBeTruthy();
  });

  it('show the address search credit only while suggestions are open', () => {
    render(<AddressSearch apiKey="k" label="Search" onPick={() => {}} fetchImpl={vi.fn() as never} />);
    expect(screen.queryByText(/Geoapify/)).toBeNull();
    expect(screen.queryByText(/OpenStreetMap/)).toBeNull();
    expect(screen.getByText('Pick a match to fill the fields below.')).toBeTruthy();
  });

  it('fill every field from the match picked in the search box', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toContain('text=48%20Oak');
      expect(url).toContain('filter=countrycode:us');
      expect(url).toContain('apiKey=k');
      return new Response(
        JSON.stringify({
          results: [
            {
              place_id: 'p1',
              formatted: '48 Oak Lane, Bullard, TX 75757, United States of America',
              housenumber: '48',
              street: 'Oak Lane',
              city: 'Bullard',
              state: 'Texas',
              state_code: 'tx',
              postcode: '75757',
            },
          ],
        }),
      );
    });
    const onPick = vi.fn();
    render(<AddressSearch apiKey="k" label="Search" onPick={onPick} fetchImpl={fetchImpl as never} />);
    const box = screen.getByRole('combobox');
    fireEvent.change(box, { target: { value: '48 Oak' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS + 10);
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const option = screen.getByRole('option', { name: /48 Oak Lane, Bullard/ });
    expect(screen.getByText('Geoapify', { selector: '.combo-credit a' })).toBeTruthy();
    expect(screen.getByText('OpenStreetMap', { selector: '.combo-credit a' })).toBeTruthy();
    fireEvent.click(option);
    expect(onPick).toHaveBeenCalledWith({ street: '48 Oak Lane', unit: '', city: 'Bullard', state: 'TX', zip: '75757' });
  });

  it('say so when the lookup refuses the key, and leave the fields to be typed', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 401 }));
    render(<AddressSearch apiKey="bad" label="Search" onPick={() => {}} fetchImpl={fetchImpl as never} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '48 Oak' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS + 10);
    });
    expect(screen.getByText(/turned down this site’s key/)).toBeTruthy();
  });
});

describe('job client and site', () => {
  it('saves a typed name as a client, with the job site as their address, and links the job', () => {
    useProject.getState().update((p) => {
      p.client = 'Dave Miller';
      p.address = { ...tyler };
    });
    render(<ProjectClientFields />);
    fireEvent.click(screen.getByRole('button', { name: 'Save Dave Miller as a client' }));
    const saved = liveClients(readClients());
    expect(saved).toEqual([expect.objectContaining({ name: 'Dave Miller', address: tyler })]);
    expect(project().clientId).toBe(saved[0].id);
    expect(screen.getByText(/Saved client: Dave Miller/)).toBeTruthy();
  });

  it('links a saved client picked from the list and takes their address for an empty site', () => {
    useClients.getState().save(makeClient('c1', { name: 'Ann Lee', address: tyler }));
    render(<ProjectClientFields />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Client' }), { target: { value: 'ann' } });
    fireEvent.click(screen.getByRole('option', { name: /Ann Lee/ }));
    expect(project()).toMatchObject({ client: 'Ann Lee', clientId: 'c1', address: tyler });
  });

  it('unlinks the job when the name is typed over', () => {
    useClients.getState().save(makeClient('c1', { name: 'Ann Lee' }));
    useProject.getState().update((p) => {
      p.client = 'Ann Lee';
      p.clientId = 'c1';
    });
    render(<ProjectClientFields />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Client' }), { target: { value: 'Ann Lee-Smith' } });
    expect(project().clientId).toBe('');
  });

  it('shows text from the old address box that could not be split, until it is cleared', () => {
    useProject.getState().update((p) => {
      p.addressNote = 'Out past the lake';
    });
    render(<ProjectClientFields />);
    expect(screen.getByText('Out past the lake')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'clear this note' }));
    expect(project().addressNote).toBe('');
  });
});

describe('clients in the Jobs panel', () => {
  const openClients = () => {
    const view = render(<JobsPanel onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clients' }));
    return view;
  };

  it('adds a client with each address part saved separately', () => {
    const { container } = openClients();
    fireEvent.click(screen.getByRole('button', { name: 'Add client' }));
    fireEvent.change(field(container, 'Name'), { target: { value: 'Dave Miller' } });
    fireEvent.change(field(container, 'Phone'), { target: { value: '903-555-0100' } });
    fireEvent.change(field(container, 'Street'), { target: { value: '1 Elm St' } });
    fireEvent.change(field(container, 'City'), { target: { value: 'Tyler' } });
    fireEvent.change(field(container, 'State'), { target: { value: 'TX' } });
    fireEvent.change(field(container, 'ZIP'), { target: { value: '75701' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save client' }));
    expect(liveClients(readClients())).toEqual([
      expect.objectContaining({ name: 'Dave Miller', phone: '903-555-0100', address: tyler }),
    ]);
    expect(within(screen.getByRole('table', { name: 'Clients' })).getByText('Dave Miller')).toBeTruthy();
  });

  it('searches the list by city', () => {
    useClients.getState().save(makeClient('a', { name: 'Dave Miller', address: tyler }));
    useClients.getState().save(makeClient('b', { name: 'Ann Lee', address: { ...tyler, city: 'Bullard' } }));
    openClients();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search clients' }), { target: { value: 'bullard' } });
    const table = screen.getByRole('table', { name: 'Clients' });
    expect(within(table).queryByText('Dave Miller')).toBeNull();
    expect(within(table).getByText('Ann Lee')).toBeTruthy();
    expect(screen.getByText('Clients (1 of 2)')).toBeTruthy();
  });

  it('starts a job for a client with their name, link and address', () => {
    useClients.getState().save(makeClient('c1', { name: 'Dave Miller', address: tyler }));
    openClients();
    fireEvent.click(screen.getByRole('button', { name: 'New job' }));
    expect(project()).toMatchObject({ name: 'Dave Miller job', client: 'Dave Miller', clientId: 'c1', address: tyler });
  });

  it('deletes a client after a second click and keeps their jobs', () => {
    useClients.getState().save(makeClient('c1', { name: 'Dave Miller' }));
    openClients();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Really delete?' }));
    expect(liveClients(readClients())).toHaveLength(0);
    expect(readClients().c1).toMatchObject({ data: null });
  });

  it('links a saved client picked in the new job form', () => {
    useClients.getState().save(makeClient('c1', { name: 'Ann Lee', address: tyler }));
    const { container } = render(<JobsPanel onClose={() => {}} />);
    fireEvent.change(field(container, 'Project name'), { target: { value: 'Lee Bath' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Client' }), { target: { value: 'Ann' } });
    fireEvent.click(screen.getByRole('option', { name: /Ann Lee/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(project()).toMatchObject({ name: 'Lee Bath', client: 'Ann Lee', clientId: 'c1', address: tyler });
  });
});
