import { describe, expect, it } from 'vitest';
import {
  formatAddress,
  isAddressEmpty,
  matchesQuery,
  migrateAddress,
  parseAddress,
  stateCode,
} from '../address';
import { makeClient, searchClients } from '../clients';
import { migrateProject } from '../../store/useProject';
import { makeProject } from '../defaults';

describe('parseAddress', () => {
  it('splits the usual one-line shape', () => {
    expect(parseAddress('123 Main St, Tyler, TX 75701')).toEqual({
      address: { street: '123 Main St', unit: '', city: 'Tyler', state: 'TX', zip: '75701' },
      complete: true,
    });
  });

  it('finds a unit, a spelled-out state, a ZIP+4 and a trailing country', () => {
    expect(parseAddress('48 Oak Ln Apt 4B, Bullard, Texas 75757-1234, USA').address).toEqual({
      street: '48 Oak Ln',
      unit: 'Apt 4B',
      city: 'Bullard',
      state: 'TX',
      zip: '75757-1234',
    });
    expect(parseAddress('9 Pine Rd, Suite 200, Tyler, TX').address).toEqual({
      street: '9 Pine Rd',
      unit: 'Suite 200',
      city: 'Tyler',
      state: 'TX',
      zip: '',
    });
  });

  it('takes the state off the end of the city when there is no comma between them', () => {
    expect(parseAddress('5 Elm St, Tyler TX 75701').address).toMatchObject({ city: 'Tyler', state: 'TX', zip: '75701' });
    expect(parseAddress('5 Elm St, Santa Fe New Mexico').address).toMatchObject({ city: 'Santa Fe', state: 'NM' });
    expect(parseAddress('5 Elm St, Kansas City MO').address).toMatchObject({ city: 'Kansas City', state: 'MO' });
  });

  it('reads a lone city and state as a city', () => {
    expect(parseAddress('Tyler, TX')).toEqual({
      address: { street: '', unit: '', city: 'Tyler', state: 'TX', zip: '' },
      complete: true,
    });
  });

  it('says when it is not sure, so the original text can be kept', () => {
    expect(parseAddress('Miller residence').complete).toBe(false);
    expect(parseAddress('lake house, behind the barn, past the gate').complete).toBe(false);
    expect(parseAddress('123 Main St').complete).toBe(true);
  });
});

describe('address helpers', () => {
  it('formats on one line with only the parts that are filled in', () => {
    expect(formatAddress({ street: '1 Elm', unit: 'Lot 3', city: 'Tyler', state: 'TX', zip: '75701' })).toBe(
      '1 Elm, Lot 3, Tyler, TX 75701',
    );
    expect(formatAddress({ street: '', unit: '', city: 'Tyler', state: '', zip: '75701' })).toBe('Tyler, 75701');
  });

  it('turns state names into codes and leaves anything else alone', () => {
    expect(stateCode('texas')).toBe('TX');
    expect(stateCode('tx')).toBe('TX');
    expect(stateCode('Ontario')).toBe('Ontario');
  });

  it('matches every word of a search anywhere', () => {
    expect(matchesQuery('Dave Miller 1 Elm Tyler TX', 'miller tyler')).toBe(true);
    expect(matchesQuery('Dave Miller 1 Elm Tyler TX', 'miller dallas')).toBe(false);
  });

  it('finds clients by name, company, city, ZIP or phone digits', () => {
    const list = [
      makeClient('a', { name: 'Dave Miller', phone: '(903) 555-0100', address: { street: '1 Elm', unit: '', city: 'Tyler', state: 'TX', zip: '75701' } }),
      makeClient('b', { name: 'Ann Lee', company: 'Lee Homes', address: { street: '', unit: '', city: 'Bullard', state: 'TX', zip: '75757' } }),
    ];
    expect(searchClients(list, 'tyler').map((c) => c.id)).toEqual(['a']);
    expect(searchClients(list, 'lee homes').map((c) => c.id)).toEqual(['b']);
    expect(searchClients(list, '75757').map((c) => c.id)).toEqual(['b']);
    expect(searchClients(list, '9035550100').map((c) => c.id)).toEqual(['a']);
    expect(searchClients(list, '').map((c) => c.id)).toEqual(['b', 'a']);
  });
});

describe('older jobs', () => {
  it('split the old single address box into parts', () => {
    expect(migrateAddress({ address: '123 Main St, Tyler, TX 75701' })).toEqual({
      address: { street: '123 Main St', unit: '', city: 'Tyler', state: 'TX', zip: '75701' },
      addressNote: '',
      clientId: '',
    });
  });

  it('keep the old text word for word when it does not split cleanly', () => {
    const m = migrateAddress({ address: 'Miller residence, out past the lake' });
    expect(m.addressNote).toBe('Miller residence, out past the lake');
  });

  it('come through migrateProject with an empty address and no client link', () => {
    const old = makeProject('Old job') as unknown as Record<string, unknown>;
    old.address = '';
    delete old.clientId;
    delete old.addressNote;
    const p = migrateProject(old as never);
    expect(isAddressEmpty(p.address)).toBe(true);
    expect(p.clientId).toBe('');
    expect(p.addressNote).toBe('');
  });

  it('keep a job saved in the new shape exactly as it was', () => {
    const p = makeProject('New job');
    p.clientId = 'c1';
    p.address = { street: '1 Elm', unit: '', city: 'Tyler', state: 'TX', zip: '75701' };
    const m = migrateProject(JSON.parse(JSON.stringify(p)));
    expect(m.address).toEqual(p.address);
    expect(m.clientId).toBe('c1');
  });
});
