// Simulated source of the Modulus clients connector (K-4): what Modulus's view modulus.pub_clients would return for the demo — the
// fictitious customer register of Modulus's demo data set (Modulus src/server/db/seed/crm-demo.ts: the group's fictitious
// subsidiaries APM, SAI, BOR, AUS, KWE, ELA, then prospects and an archived customer). Rows use the view's column names, so the
// simulation goes through the same parsing as a real read. Ids are fixed here (Modulus draws its own); a real read links
// Keystone's clients to Modulus's ids. Used on a demo database only (MODULUS_SOURCE=simulation).

type Row = Record<string, unknown>;

const sim = (n: number) => `0d0c1a5e-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (d: string) => `${d}T08:00:00+00:00`;

export const SIMULATED_PUB_CLIENTS: readonly Row[] = [
  { id: sim(1), name: 'Atlas Process Maroc', code3: 'APM', filiale_code: 'APM', code: 'APM', type: 'filiale', statut: 'client', segment: 'other', pays: 'MA', ville: 'Kénitra' },
  { id: sim(2), name: 'Sahel Agro Industries', code3: 'SAI', filiale_code: 'SAI', code: 'SAI', type: 'filiale', statut: 'client', segment: 'other', pays: 'SN', ville: 'Thiès' },
  { id: sim(3), name: 'Borélia Industries', code3: 'BOR', filiale_code: 'BOR', code: 'BOR', type: 'filiale', statut: 'client', segment: 'other', pays: 'CA', ville: 'Val-d’Or' },
  { id: sim(4), name: 'Australis Process', code3: 'AUS', filiale_code: 'AUS', code: 'AUS', type: 'filiale', statut: 'client', segment: 'other', pays: 'AU', ville: 'Kalgoorlie' },
  { id: sim(5), name: 'Kwena Process', code3: 'KWE', filiale_code: 'KWE', code: 'KWE', type: 'filiale', statut: 'client', segment: 'other', pays: 'ZA', ville: 'Rustenburg' },
  { id: sim(6), name: 'Industries de la Lagune', code3: 'ELA', filiale_code: 'ELA', code: 'ELA', type: 'filiale', statut: 'client', segment: 'other', pays: 'CI', ville: 'Abidjan' },
  { id: sim(7), name: 'Mine de Kéréba', code3: null, filiale_code: null, code: 'MINE-KEREBA', type: 'site_minier', statut: 'prospect', segment: 'open_pit', pays: 'ML', ville: 'Région de Kayes' },
  { id: sim(8), name: 'Mine de Kopano', code3: null, filiale_code: null, code: 'MINE-KOPANO', type: 'site_minier', statut: 'prospect', segment: 'open_pit', pays: 'ZA', ville: 'Limpopo' },
  { id: sim(9), name: 'Carrières du Val d’Orme', code3: null, filiale_code: null, code: 'VAL-DORME', type: 'externe', statut: 'prospect', segment: 'quarry', pays: 'FR', ville: 'Orléans' },
  { id: sim(10), name: 'Minera Puna Verde', code3: null, filiale_code: null, code: 'PUNA-VERDE', type: 'externe', statut: 'prospect', segment: 'open_pit', pays: 'PE', ville: 'Arequipa' },
  { id: sim(11), name: 'Volta Process Services', code3: null, filiale_code: null, code: 'VOLTA-PROC', type: 'externe', statut: 'prospect', segment: 'other', pays: 'GH', ville: 'Takoradi' },
  { id: sim(12), name: 'Veldspar Quarries', code3: null, filiale_code: null, code: 'VELDSPAR', type: 'externe', statut: 'prospect', segment: 'quarry', pays: 'ZA', ville: 'Pretoria' },
  { id: sim(13), name: 'Nordhaven Mining', code3: null, filiale_code: null, code: 'NORDHAVEN', type: 'externe', statut: 'prospect', segment: 'open_pit', pays: 'CA', ville: 'Thunder Bay' },
  { id: sim(14), name: 'Granulats de l’Estuaire', code3: null, filiale_code: null, code: 'GRANULATS-ESTUAIRE', type: 'externe', statut: 'prospect', segment: 'quarry', pays: 'FR', ville: 'Saint-Nazaire' },
  { id: sim(15), name: 'Tunnelia Travaux', code3: null, filiale_code: null, code: 'TUNNELIA', type: 'externe', statut: 'prospect', segment: 'construction', pays: 'FR', ville: 'Lyon' },
  { id: sim(16), name: 'Carrière des Trois Puits', code3: null, filiale_code: null, code: 'TROIS-PUITS', type: 'externe', statut: 'client', segment: 'quarry', pays: 'FR', ville: 'Limoges', archive_le: at('2026-02-02') },
].map((r) => ({ sites: [], archive_le: null, maj_le: at('2026-11-30'), ...r }));

/** The simulated read, as `select to_jsonb(v) from modulus.pub_clients v` would return it. */
export const simulatedModulusClients = (): Row[] => SIMULATED_PUB_CLIENTS.map((r) => ({ ...r }));
