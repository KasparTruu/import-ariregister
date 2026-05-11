import chalk from 'chalk';
import { openDb, getByCode } from '../../db.js';
import { output } from '../../formatter.js';

export function getCommand(opts) {
  if (!opts.code) {
    console.error(chalk.red('--code is required'));
    process.exit(1);
  }

  let db;
  try {
    db = openDb(opts.db);
  } catch (err) {
    console.error(chalk.red(`Cannot open database "${opts.db}": ${err.message}`));
    process.exit(1);
  }

  const row = getByCode(db, opts.code);
  db.close();

  if (!row) {
    console.error(chalk.yellow(`No company found with code: ${opts.code}`));
    process.exit(1);
  }

  output([row], opts.format, { single: opts.format === 'table' });
}

