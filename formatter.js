import Table from 'cli-table3';
import chalk from 'chalk';

const FRIENDLY = {
  ariregistri_kood:                  'Code',
  nimi:                              'Name',
  ettevotja_oiguslik_vorm:           'Legal form',
  ettevotja_oigusliku_vormi_alaliik: 'Subtype',
  kmkr_nr:                           'VAT no.',
  ettevotja_staatus:                 'Status code',
  ettevotja_staatus_tekstina:        'Status',
  ettevotja_esmakande_kpv:           'Registered',
  ettevotja_aadress:                 'Address',
  asukoht_ettevotja_aadressis:       'Location',
  asukoha_ehak_kood:                 'EHAK code',
  asukoha_ehak_tekstina:             'County',
  indeks_ettevotja_aadressis:        'Postal code',
  ads_adr_id:                        'ADS addr ID',
  ads_ads_oid:                       'ADS OID',
  ads_normaliseeritud_taisaadress:   'Normalised address',
  teabesysteemi_link:                'Registry link',
  email:                             'Email',
  website:                           'Website',
  imported_at:                       'Imported at',
};

const LIST_COLUMNS = [
  'ariregistri_kood',
  'nimi',
  'ettevotja_staatus_tekstina',
  'ettevotja_esmakande_kpv',
  'asukoha_ehak_tekstina',
  'email',
  'website',
];

function statusColor(status) {
  if (!status) return chalk.gray('—');
  if (status.includes('kantud')) return chalk.green(status);
  if (status.includes('Kustutatud')) return chalk.red(status);
  return chalk.yellow(status);
}

export function formatTable(rows, { single = false } = {}) {
  if (!rows || rows.length === 0) {
    console.log(chalk.yellow('No results found.'));
    return;
  }

  if (single) {
    const row = rows[0];
    const table = new Table({ style: { head: [], border: [] } });
    for (const [key, val] of Object.entries(row)) {
      if (key === 'imported_at') continue;
      const label = chalk.bold(FRIENDLY[key] || key);
      let display = val ?? chalk.gray('—');
      if (key === 'ettevotja_staatus_tekstina') display = statusColor(val);
      if (key === 'teabesysteemi_link' && val) display = chalk.cyan(val);
      table.push([label, display]);
    }
    console.log(table.toString());
  } else {
    const head = LIST_COLUMNS.map(k => chalk.bold(FRIENDLY[k] || k));
    const table = new Table({
      head,
      style: { head: [], border: [] },
      wordWrap: false,
    });
    for (const row of rows) {
      table.push(LIST_COLUMNS.map((k) => {
        const v = row[k];
        if (k === 'ettevotja_staatus_tekstina') return statusColor(v);
        return v ?? chalk.gray('—');
      }));
    }
    console.log(table.toString());
    console.log(chalk.gray(`  ${rows.length} result(s)`));
  }
}

export function formatJson(rows) {
  console.log(JSON.stringify(rows, null, 2));
}

export function formatCsv(rows) {
  if (!rows || rows.length === 0) return;
  const keys = Object.keys(rows[0]);
  console.log(keys.join(','));
  for (const row of rows) {
    const line = keys.map(k => {
      const v = row[k];
      if (v === null || v === undefined) return '';
      const s = String(v);
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    }).join(',');
    console.log(line);
  }
}

export function output(rows, fmt, opts = {}) {
  switch (fmt) {
    case 'json': return formatJson(rows);
    case 'csv':  return formatCsv(rows);
    default:     return formatTable(rows, opts);
  }
}
