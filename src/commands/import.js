import chalk from 'chalk';
import cliProgress from 'cli-progress';
import {
  dropIndexes,
  getMeta,
  makeBatchTransaction,
  beginBulkSQLiteImport,
  endBulkSQLiteImport,
  openDb,
  prepareBatchInsert,
  rebuildIndexes,
  setMeta,
} from '../../db.js';
import { streamCsv, DEFAULT_SIMPLE_URL } from '../../downloader.js';
import { createCsvParser } from '../../parser.js';

function resolveImportPerf(opts) {
  const profile = String(opts.profile || 'auto').toLowerCase();
  const raw = opts.batchSize;

  let batchSize;
  if (raw !== undefined && raw !== null && String(raw).toLowerCase() !== 'auto') {
    const n = Number.parseInt(String(raw), 10);
    if (Number.isFinite(n) && n > 0) batchSize = Math.min(n, 100_000);
  }
  if (batchSize == null) {
    if (profile === 'low') batchSize = 1_500;
    else if (profile === 'high') batchSize = 32_000;
    else batchSize = 8_000;
  }

  return { profile, batchSize };
}

export async function importCommand(opts) {
  const url = opts.url || DEFAULT_SIMPLE_URL;
  const startTime = Date.now();

  console.log(chalk.bold('\n🇪🇪  Estonian Business Registry Importer'));
  console.log(chalk.gray('─'.repeat(50)));

  const db = openDb(opts.db);
  console.log(chalk.gray(`Database: ${opts.db}`));

  const lastImport = getMeta(db, 'last_import');
  if (opts.incremental) {
    console.log(
      chalk.yellow(
        '`--incremental` is not implemented yet; full dataset will be imported. (Source dump has no usable change marker for partial updates.)',
      ),
    );
    if (lastImport) {
      console.log(chalk.gray(`Previous import timestamp in DB meta: ${lastImport}`));
    }
  }

  const { profile: perfProfile, batchSize } = resolveImportPerf(opts);

  console.log(chalk.bold('\n↓ Downloading...'));
  const dlBar = new cliProgress.SingleBar(
    {
      format: '  {bar} {percentage}% | {value}/{total} MB',
      barCompleteChar: '█',
      barIncompleteChar: '░',
      hideCursor: true,
      clearOnComplete: true,
    },
    cliProgress.Presets.shades_classic,
  );
  dlBar.start(100, 0);

  let csvStream;
  try {
    csvStream = await streamCsv(url, (downloaded, total) => {
      const downloadedMb = Math.round((downloaded / 1024 / 1024) * 10) / 10;
      if (total) {
        const totalMb = Math.round((total / 1024 / 1024) * 10) / 10;
        dlBar.setTotal(totalMb);
      }
      dlBar.update(downloadedMb);
    });
  } catch (err) {
    dlBar.stop();
    console.error(chalk.red(`\nDownload failed: ${err?.message || String(err)}`));
    process.exit(1);
  }
  dlBar.stop();
  console.log(chalk.green('  ✓ Download complete'));

  console.log(chalk.bold('\n⚡ Importing...'));
  dropIndexes(db);

  let totalRows = 0;
  let skippedRows = 0;
  const pragmaState = beginBulkSQLiteImport(db, perfProfile);
  let pragmaEnded = false;
  try {
    const stmt = prepareBatchInsert(db);
    const insertBatch = makeBatchTransaction(db, stmt);

    const impBar = new cliProgress.SingleBar(
      {
        format: '  {bar} {value} rows | {speed} rows/s | elapsed: {duration_formatted}',
        barCompleteChar: '█',
        barIncompleteChar: '░',
        hideCursor: true,
        clearOnComplete: true,
      },
      cliProgress.Presets.shades_classic,
    );
    impBar.start(350000, 0, { speed: '—' });

    let batch = [];
    let lastSpeedCheck = Date.now();
    let lastSpeedRows = 0;

    let interrupted = false;
    const sigintHandler = () => {
      interrupted = true;
      impBar.stop();
      if (batch.length > 0) {
        try {
          insertBatch(batch);
        } catch {
          // best-effort flush on interrupt
        }
      }
      console.log(chalk.yellow('\n\n⚠ Interrupted — partial data committed.'));
      if (!pragmaEnded) {
        endBulkSQLiteImport(db, pragmaState);
        pragmaEnded = true;
      }
      printSummary(totalRows, skippedRows, startTime);
      process.exit(130);
    };
    process.once('SIGINT', sigintHandler);

    await new Promise((resolve, reject) => {
      const parser = createCsvParser({
        onRow(record) {
          if (interrupted) return;
          batch.push(record);
          totalRows++;

          if (batch.length >= batchSize) {
            try {
              insertBatch(batch);
            } catch {
              skippedRows += batch.length;
            }
            batch = [];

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
        onSkipped() {
          skippedRows++;
        },
      });

      parser.on('error', reject);
      parser.on('end', resolve);
      csvStream.pipe(parser);
    });

    if (batch.length > 0) {
      try {
        insertBatch(batch);
      } catch {
        skippedRows += batch.length;
      }
    }

    impBar.update(totalRows);
    impBar.stop();
    process.removeListener('SIGINT', sigintHandler);

    process.stdout.write(chalk.gray('  Building indexes...'));
    rebuildIndexes(db);
    console.log(chalk.green(' done'));
  } finally {
    if (!pragmaEnded) {
      endBulkSQLiteImport(db, pragmaState);
      pragmaEnded = true;
    }
  }

  const elapsedMs = Date.now() - startTime;
  setMeta(db, 'last_import', new Date().toISOString());
  setMeta(db, 'last_import_count', totalRows);
  setMeta(db, 'last_import_duration_ms', elapsedMs);

  db.close();
  printSummary(totalRows, skippedRows, startTime);
}

function printSummary(totalRows, skippedRows, startTime) {
  const elapsed = (Date.now() - startTime) / 1000;
  const rps = elapsed > 0 ? Math.round(totalRows / elapsed) : 0;

  console.log(chalk.bold('\n── Summary ─────────────────────────────────────────'));
  console.log(`  ${chalk.green('✓')} Imported : ${chalk.bold(totalRows.toLocaleString())} records`);
  if (skippedRows > 0) {
    console.log(`  ${chalk.yellow('⚠')} Skipped  : ${skippedRows.toLocaleString()} rows (malformed)`);
  }
  console.log(`  ${chalk.cyan('⏱')} Time     : ${elapsed.toFixed(2)}s`);
  console.log(`  ${chalk.cyan('⚡')} Speed    : ${rps.toLocaleString()} rows/sec`);
  console.log(chalk.gray('─'.repeat(50)) + '\n');
}

