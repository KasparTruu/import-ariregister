import chalk from 'chalk';
import Table from 'cli-table3';
import { openDb, getStats } from '../../db.js';

export function statsCommand(opts) {
  let db;
  try {
    db = openDb(opts.db);
  } catch (err) {
    console.error(chalk.red(`Cannot open database "${opts.db}": ${err.message}`));
    console.error(chalk.gray('Run `node importer.js import` first.'));
    process.exit(1);
  }

  const s = getStats(db);
  db.close();

  console.log(chalk.bold('\n🇪🇪  Registry Statistics'));
  console.log(chalk.gray('─'.repeat(50)));

  const summary = new Table({ style: { head: [], border: [] } });
  summary.push(
    [chalk.bold('Total companies'), chalk.bold(s.total.toLocaleString())],
    [chalk.bold('Active (registered)'), chalk.green(s.active.toLocaleString())],
    [chalk.bold('Deleted'), chalk.red(s.deleted.toLocaleString())],
    [
      chalk.bold('Other / suspended'),
      chalk.yellow((s.total - s.active - s.deleted).toLocaleString()),
    ],
  );
  if (s.lastImport) {
    summary.push(
      [chalk.bold('Last import'), new Date(s.lastImport).toLocaleString()],
      [chalk.bold('Records imported'), Number(s.lastCount).toLocaleString()],
      [chalk.bold('Import duration'), `${(Number(s.lastTime) / 1000).toFixed(2)}s`],
    );
  }
  console.log(summary.toString());

  if (s.counties.length > 0) {
    console.log(chalk.bold('\n  Top counties by company count:'));
    const ctTable = new Table({
      head: [chalk.bold('County'), chalk.bold('Companies')],
      style: { head: [], border: [] },
    });
    for (const c of s.counties) {
      ctTable.push([c.county || '—', c.n.toLocaleString()]);
    }
    console.log(ctTable.toString());
  }
  console.log();
}

