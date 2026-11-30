// DK-3 (Vector D-3): the request of POST /api/v1/project-numbers and the keys of PROJECT_NUMBERS_KEYS.
import { describe, expect, it } from 'vitest';
import { parseReservationKeys, parseReservationRequest } from './project-numbers';

describe('parseReservationRequest', () => {
  it('reads the French names of Vector’s draft and the English ones', () => {
    expect(parseReservationRequest({ code_client: 'abc', objet: ' Spare parts ', reference: 'DE-2026-0012', client: 'Client ABC' })).toEqual({
      ok: true, value: { clientCode3: 'ABC', purpose: 'Spare parts', reference: 'DE-2026-0012', clientName: 'Client ABC' },
    });
    expect(parseReservationRequest({ clientCode3: 'ABC', purpose: 'Liners', reference: 'AF-2026-0042 / B' })).toEqual({
      ok: true, value: { clientCode3: 'ABC', purpose: 'Liners', reference: 'AF-2026-0042 / B', clientName: null },
    });
  });

  it('refuses what the chrono cannot take', () => {
    expect(parseReservationRequest(null)).toEqual({ ok: false, error: 'Body must be a JSON object' });
    expect(parseReservationRequest({ code_client: 'AB1', objet: 'x', reference: 'r' })).toMatchObject({ ok: false, error: 'code_client must be three capital letters' });
    expect(parseReservationRequest({ code_client: 'ABC', objet: '', reference: 'r' })).toMatchObject({ ok: false, error: 'objet is required' });
    expect(parseReservationRequest({ code_client: 'ABC', objet: 'x', reference: ' ' })).toMatchObject({ ok: false, error: 'reference is required' });
    expect(parseReservationRequest({ code_client: 'ABC', objet: 'x', reference: 'r'.repeat(81) })).toMatchObject({ ok: false });
  });
});

describe('parseReservationKeys', () => {
  it('reads one key per tool; refuses an unknown tool, a short key, a repeated tool or key', () => {
    expect(parseReservationKeys('vector=0123456789abcdef, modulus=fedcba9876543210')).toEqual({ ok: true, keys: { vector: '0123456789abcdef', modulus: 'fedcba9876543210' } });
    expect(parseReservationKeys('arche=0123456789abcdef').ok).toBe(false);
    expect(parseReservationKeys('vector=short').ok).toBe(false);
    expect(parseReservationKeys('vector=0123456789abcdef,vector=0123456789abcdeg').ok).toBe(false);
    expect(parseReservationKeys('vector=0123456789abcdef,modulus=0123456789abcdef').ok).toBe(false);
  });
});
