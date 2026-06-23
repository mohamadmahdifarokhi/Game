import {
  filterRegisteredContacts,
  sanitizeContactIds,
} from './friends.contacts';

describe('sanitizeContactIds', () => {
  it('keeps valid positive integer ids in first-seen order', () => {
    expect(sanitizeContactIds([10, 20, 30], 999)).toEqual([10, 20, 30]);
  });

  it('drops the requester own id', () => {
    expect(sanitizeContactIds([10, 42, 20], 42)).toEqual([10, 20]);
  });

  it('de-duplicates repeated ids', () => {
    expect(sanitizeContactIds([10, 10, 20, 10], 999)).toEqual([10, 20]);
  });

  it('rejects non-integer, non-positive, and non-number values', () => {
    expect(
      sanitizeContactIds([0, -5, 1.5, NaN, '10', null, undefined, 7], 999),
    ).toEqual([7]);
  });

  it('returns an empty list for non-array input', () => {
    expect(sanitizeContactIds(undefined, 1)).toEqual([]);
    expect(sanitizeContactIds(null, 1)).toEqual([]);
    expect(sanitizeContactIds('10,20', 1)).toEqual([]);
  });
});

describe('filterRegisteredContacts', () => {
  it('keeps only candidates that are registered players', () => {
    expect(filterRegisteredContacts([10, 20, 30], [20, 40])).toEqual([20]);
  });

  it('preserves candidate order', () => {
    expect(filterRegisteredContacts([30, 10, 20], [10, 20, 30])).toEqual([
      30, 10, 20,
    ]);
  });

  it('returns an empty list when no candidates are registered', () => {
    expect(filterRegisteredContacts([10, 20], [99])).toEqual([]);
  });

  it('returns an empty list when there are no candidates', () => {
    expect(filterRegisteredContacts([], [10, 20])).toEqual([]);
  });
});
