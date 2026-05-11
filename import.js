import chalk from 'chalk';
import cliProgress from 'cli-progress';
import { openDb, dropIndexes, rebuildIndexes, prepareBatchInsert, makeBatchTransaction, setMeta, getMeta } from '../db.js';
import { streamCsv, DEFAULT_URL } from '../downloader.js';
import { createCsvParser } from '../parser.js';

const BATCH_SIZE = 1000;

export async function importCommand(opts) {
  const url = opts.url || DEFAULT_URL;
  const startTime = Date.now();

  console.log(chalk.bold('\n🇪🇪  Estonian Business Registry Importer'));
  console.log(chalk.gray('─'.repeat(50)));

  // ── Open DB ──────────────────────────────────────────
  const db = openDb(opts.db);
  console.log(chalk.gray(`Database: ${opts.db}`));

  // ── Incremental mode check ────────────────────────────
  const lastImport = getMeta(db, 'last_import');
  if (opts.incremental && lastImport) {
    console.log(chalk.cyan(`Incremental mode — last import: ${lastImport}`));
  }

  // ── Download progress bar ─────────────────────────────
  console.log(chalk.bold('\n↓ Downloading...'));
  const dlBar = new cliProgress.SingleBar({
    format: '  {bar} {percentage}% | {value}/{total} MB',
    barCompleteChar: '█',
    barIncompleteChar: '░',
    hideCursor: true,
    clearOnComplete: true,
  }, cliProgress.Presets.shades_classic);
  dlBar.start(100, 0);

  let csvStream;
  try {
    csvStream = await streamCsv(url, (downloaded, total) => {
      if (total) {
        dlBar.setTotal(Math.round(total / 1024 / 1024 * 10) / 10);
        dlBar.update(Math.round(downloaded / 1024 / 1024 * 10) / 10);
      } else {
        dlBar.update(Math.round(downloaded / 1024 / 1024 * 10) / 10);
      }
    });
  } catch (err) {
    dlBar.stop();
    console.error(chalk.red(`\nDownload failed: ${err.message}`));
    process.exit(1);
  }
  dlBar.stop();
  console.log(chalk.green('  ✓ Download complete'));

  // ── Drop indexes for fast bulk insert ─────────────────
  console.log(chalk.bold('⚡ Importing...'));
  dropIndexes(db);

  const stmt = prepareBatchInsert(db);
  const insertBatch = makeBatchTransaction(db, stmt);

  // ── Import progress bar ───────────────────────────────
  const impBar = new cliProgress.SingleBar({
    format: '  {bar} {value} rows | {speed} rows/s | elapsed: {duration_formatted}',
    barCompleteChar: '=',
    barIncompleteChar: '-',
    hideCursor: true,
    clearOnComplete: true,
  }, cliProgress.Presets.shades_classic);
  impBar.start(350000, 0, { speed: '-' });

  // ── Graceful Ctrl+C handler ───────────────────────────
  let interrupted = false;
  const sigintHandler = () => {
    interrupted = true;
    impBar.stop();
    if (batch.length > 0) {
      try { insertBatch(batch); } catch (_) {}
    }
    console.log(chalk.yellow('\n\n⚠ Interrupted — partial data committed.'));
    printSummary(totalRows, skippedRows, startTime);
    process.exit(130);
  };
  process.once('SIGINT', sigintHandler);

  let batch = [];
  let totalRows = 0;
  let skippedRows = 0;
  let lastSpeedCheck = Date.now();
  let lastSpeedRows = 0;

  await new Promise((resolve, reject) => {
    const parser = createCsvParser({
      onRow(record) {
        if (interrupted) return;
        batch.push(record);
        totalRows++;

        if (batch.length >= BATCH_SIZE) {
          try {
            insertBatch(batch);
          } catch (err) {
            skippedRows += batch.length;
          }
          batch = [];

          // Update progress + speed every batch
          const now = Date.now();
          const elapsed = (now - lastSpeedCheck) / 1000;
          if (elapsed >= 0.5) {
            const speed = Math.round((totalRows - lastSpeedRows) / elapsed);
            impBar.update(totalRows, { speed });
            lastSpeedCheck = now;
            lastSpeedRows = totalRows;
          } else {
            impBar.update(totalRows);
          }
        }
      },
      onSkipped(rowIndex, err) {
        skippedRows++;
      },
    });

    parser.on('error', reject);
    parser.on('end', resolve);
    csvStream.pipe(parser);
  });

  // Flush remaining rows
  if (batch.length > 0) {
    try { insertBatch(batch); } catch (_) { skippedRows += batch.length; }
  }

  impBar.update(totalRows);
  impBar.stop();
  process.removeListener('SIGINT', sigintHandler);

  // ── Rebuild indexes ────────────────────────────────────
  process.stdout.write(chalk.gray('  Building indexes...'));
  rebuildIndexes(db);
  console.log(chalk.green(' done'));

  // ── Save metadata ──────────────────────────────────────
  const elapsed = Date.now() - startTime;
  setMeta(db, 'last_import', new Date().toISOString());
  setMeta(db, 'last_import_count', totalRows);
  setMeta(db, 'last_import_duration_ms', elapsed);

  db.close();
  printSummary(totalRows, skippedRows, startTime);
}

function printSummary(totalRows, skippedRows, startTime) {
  const elapsed = (Date.now() - startTime) / 1000;
  const rps = Math.round(totalRows / elapsed);

  console.log(chalk.bold('\n── Summary ─────────────────────────────────────────'));
  console.log(`  ${chalk.green('+')} Imported : ${chalk.bold(totalRows.toLocaleString())} records`);
  if (skippedRows > 0) {
    console.log(`  ${chalk.yellow('!')} Skipped  : ${skippedRows.toLocaleString()} rows (malformed)`);
  }
  console.log(`  ${chalk.cyan('🕒')} Time     : ${elapsed.toFixed(2)}s`);
  console.log(`  ${chalk.cyan('🚀')} Speed    : ${rps.toLocaleString()} rows/sec`);
  console.log(chalk.gray('---'.repeat(50)) + '\n');
}
