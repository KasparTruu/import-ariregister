import chalk from 'chalk';
import { openDb, searchCompanies } from '../db.js';
import { output } from '../formatter.js';

export function searchCommand(opts) {
  if (!opts.name && !opts.status && !opts.county) {
    console.error(chalk.red('Provide at least one filter: --name, --status, or --county'));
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
    name:   opts.name,
    status: opts.status,
    county: opts.county,
    limit:  opts.limit,
  });
  db.close();

  output(rows, opts.format);
}
