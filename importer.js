#!/usr/bin/env node
import { program } from 'commander';
import { importCommand } from './src/commands/import.js';
import { importGeneralCommand } from './src/commands/importGeneral.js';
import { statsCommand } from './src/commands/stats.js';
import { searchCommand } from './src/commands/search.js';
import { getCommand } from './src/commands/get.js';
import { exportCommand } from './src/commands/export.js';

program.name('importer').description('Estonian Business Registry CLI importer').version('1.0.0');

program
  .command('import')
  .description('Download and import all records from the Estonian Business Registry')
  .option('--db <path>', 'Path to the SQLite database file', 'registry.db')
  .option('--url <url>', 'Override the download URL')
  .option('--incremental', 'Reserved: partial imports are not implemented; full import runs and a warning is printed')
  .option('--profile <profile>', 'Performance profile: low, auto, high', 'auto')
  .option('--batch-size <n>', 'Rows per transaction batch (higher is faster, uses more RAM)', 'auto')
  .action(importCommand);

program
  .command('import-general')
  .description('Download and import General data (contacts) into the database')
  .option('--db <path>', 'Path to the SQLite database file', 'registry.db')
  .option('--url <url>', 'Override the download URL')
  .option('--profile <profile>', 'Performance profile: low, auto, high', 'auto')
  .option(
    '--batch-size <n>',
    'Contacts queued per SQLite transaction (higher is faster; uses more RAM)',
    'auto',
  )
  .action(importGeneralCommand);

program
  .command('stats')
  .description('Show database statistics')
  .option('--db <path>', 'Path to the SQLite database file', 'registry.db')
  .action(statsCommand);

program
  .command('search')
  .description('Search companies by name, status, or county')
  .option('--db <path>', 'Path to the SQLite database file', 'registry.db')
  .option('--name <name>', 'Partial company name match')
  .option('--status <status>', 'Filter by status text (e.g. "Registrisse kantud")')
  .option('--county <county>', 'Filter by county/maakond (e.g. "Harju maakond")')
  .option('--contact <text>', 'Filter by contact value (email/website)')
  .option('--contact-type <type>', 'Contact type: email or website')
  .option('--limit <n>', 'Maximum number of results', '20')
  .option('--format <fmt>', 'Output format: table, json, csv', 'table')
  .action(searchCommand);

program
  .command('get')
  .description('Look up a company by registry code')
  .option('--db <path>', 'Path to the SQLite database file', 'registry.db')
  .option('--code <code>', 'Registry code (ariregistri_kood)')
  .option('--format <fmt>', 'Output format: table, json, csv', 'table')
  .action(getCommand);

program
  .command('export')
  .description('Export filtered results to a CSV file')
  .option('--db <path>', 'Path to the SQLite database file', 'registry.db')
  .option('--name <name>', 'Filter by partial company name')
  .option('--status <status>', 'Filter by status text')
  .option('--county <county>', 'Filter by county/maakond')
  .option('--contact <text>', 'Filter by contact value (email/website)')
  .option('--contact-type <type>', 'Contact type: email or website')
  .option('--out <file>', 'Output CSV file path', 'export.csv')
  .action(exportCommand);

await program.parseAsync();
