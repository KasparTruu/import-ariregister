import fs from 'fs';
import chalk from 'chalk';
import { openDb, searchCompanies } from '../../db.js';

export function exportCommand(opts) {
  if (!opts.name && !opts.status && !opts.county && !opts.contact && !opts.contactType) {
    console.error(
      chalk.red(
        'Provide at least one filter: --name, --status, --county, --contact, or --contact-type',
      ),
    );
    process.exit(1);
  }

  let db;
  try {
    db = openDb(opts.db);
  } catch (err) {
    console.error(chalk.red(`Cannot open database "${opts.db}": ${err.message}`));
    process.exit(1);
  }

  const rows = searchCompanies(db, {
    name: opts.name,
    status: opts.status,
    county: opts.county,
    contact: opts.contact,
    contactType: opts.contactType,
    limit: 999999,
  });
  db.close();

  if (rows.length === 0) {
    console.log(chalk.yellow('No results matched the filter — nothing exported.'));
    return;
  }

  const keys = Object.keys(rows[0]);
  const lines = [keys.join(',')];

  for (const row of rows) {
    const line = keys
      .map((k) => {
        const v = row[k];
        if (v === null || v === undefined) return '';
        const s = String(v);
        return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
      })
      .join(',');
    lines.push(line);
  }

  fs.writeFileSync(opts.out, lines.join('\n'), 'utf-8');
  console.log(chalk.green(`✓ Exported ${rows.length.toLocaleString()} records to ${opts.out}`));
}

