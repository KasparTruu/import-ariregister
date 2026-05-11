import { parse } from 'csv-parse';

const COLUMNS = [
  'nimi',
  'ariregistri_kood',
  'ettevotja_oiguslik_vorm',
  'ettevotja_oigusliku_vormi_alaliik',
  'kmkr_nr',
  'ettevotja_staatus',
  'ettevotja_staatus_tekstina',
  'ettevotja_esmakande_kpv',
  'ettevotja_aadress',
  'asukoht_ettevotja_aadressis',
  'asukoha_ehak_kood',
  'asukoha_ehak_tekstina',
  'indeks_ettevotja_aadressis',
  'ads_adr_id',
  'ads_ads_oid',
  'ads_normaliseeritud_taisaadress',
  'teabesysteemi_link',
];

function parseDate(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const m = trimmed.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  // Basic sanity check
  const d = new Date(`${yyyy}-${mm}-${dd}`);
  if (isNaN(d.getTime())) return null;
  return `${yyyy}-${mm}-${dd}`;
}


function coerce(value) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

function mapRecord(record) {
  const obj = {};
  for (let i = 0; i < COLUMNS.length; i++) {
    const col = COLUMNS[i];
    const raw = record[i];
    if (col === 'ettevotja_esmakande_kpv') {
      obj[col] = parseDate(raw);
    } else {
      obj[col] = coerce(raw);
    }
  }
  return obj;
}


export function createCsvParser({ onRow, onSkipped } = {}) {
  let rowIndex = 0;
  let headerValidated = false;

  const parser = parse({
    delimiter: ';',
    skip_empty_lines: true,
    trim: false,
    bom: true,
    relax_column_count: true,
  });

  parser.on('data', (record) => {
    rowIndex++;

    if (rowIndex === 1) {
      headerValidated = true;
      if (record[0] && record[0].toLowerCase().includes('nimi')) return;
    }

    try {
      const mapped = mapRecord(record);
      if (!mapped.ariregistri_kood) return;
      if (onRow) onRow(mapped);
    } catch (err) {
      if (onSkipped) onSkipped(rowIndex, err);
    }
  });

  return parser;
}
