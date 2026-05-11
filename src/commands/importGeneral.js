import chalk from 'chalk';
import cliProgress from 'cli-progress';
import {
  beginBulkSQLiteImport,
  clearContactsTable,
  dropContactIndexes,
  endBulkSQLiteImport,
  makeContactsInsertTransaction,
  openDb,
  rebuildContactIndexes,
  setMeta,
} from '../../db.js';
import { streamGeneralJson, DEFAULT_GENERAL_URL } from '../../downloader.js';

/** Contacts accumulated before one SQLite transaction (each txn uses chunked multi-row INSERT internally). */
function resolveContactBatchSize(opts) {
  const profile = String(opts.profile || 'auto').toLowerCase();
  const raw = opts.batchSize;

  let batchSize;
  if (raw !== undefined && raw !== null && String(raw).toLowerCase() !== 'auto') {
    const n = Number.parseInt(String(raw), 10);
    if (Number.isFinite(n) && n > 0) batchSize = Math.min(n, 200_000);
  }
  if (batchSize == null) {
    if (profile === 'low') batchSize = 12_000;
    else if (profile === 'high') batchSize = 128_000;
    else batchSize = 48_000;
  }
  return { profile, batchSize };
}

function normalizeContactTypeGroup(type) {
  if (type === 'EMAIL' || type === 'email') return 'email';
  if (type === 'WWW' || type === 'www') return 'website';
  const t = String(type || '').toUpperCase();
  if (t === 'EMAIL') return 'email';
  if (t === 'WWW') return 'website';
  return 'other';
}

export async function importGeneralCommand(opts) {
  // Lazy-load so `--help` works even before `npm install`.
  let parser;
  let streamArray;
  try {
    ({ parser } = (await import('stream-json')).default);
    ({ streamArray } = (await import('stream-json/streamers/StreamArray.js')).default);
  } catch (err) {
    console.error(
      chalk.red(
        'Missing dependency: stream-json. Run `npm install` and try again.',
      ),
    );
    console.error(chalk.gray(err?.message || String(err)));
    process.exit(1);
  }

  const url = opts.url || DEFAULT_GENERAL_URL;
  const startTime = Date.now();
  const { profile: perfProfile, batchSize: contactTxnBatchSize } = resolveContactBatchSize(opts);

  console.log(chalk.bold('\n🇪🇪  Estonian Business Registry — General data import'));
  console.log(chalk.gray('─'.repeat(50)));

  const db = openDb(opts.db);
  console.log(chalk.gray(`Database: ${opts.db}`));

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

  let jsonStream;
  try {
    jsonStream = await streamGeneralJson(url, (downloaded, total) => {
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

  console.log(chalk.bold('\n⚡ Importing contacts from General data...'));
  console.log(
    chalk.gray(
      '  Contact indexes only (company indexes unchanged); contacts table cleared then bulk load.',
    ),
  );
  dropContactIndexes(db);
  clearContactsTable(db);

  let batch = [];
  let totalContacts = 0;
  let totalCompaniesSeen = 0;
  let lastSpeedCheck = Date.now();
  let lastSpeedContacts = 0;

  const pragmaState = beginBulkSQLiteImport(db, perfProfile);
  let pragmaEnded = false;
  try {
    const insertBatch = makeContactsInsertTransaction(db, { conflict: 'ignore' });

    const impBar = new cliProgress.SingleBar(
      {
        format: '  {bar} {value} contacts | {speed} contacts/s | elapsed: {duration_formatted}',
        barCompleteChar: '█',
        barIncompleteChar: '░',
        hideCursor: true,
        clearOnComplete: true,
      },
      cliProgress.Presets.shades_classic,
    );
    impBar.start(100000, 0, { speed: '—' });

    const pipeline = jsonStream
      .pipe(parser({ highWaterMark: 1024 * 1024 }))
      .pipe(streamArray({ highWaterMark: 128 }));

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
      console.log(chalk.gray(`Companies scanned: ${totalCompaniesSeen.toLocaleString()}`));
      console.log(chalk.gray(`Contacts imported: ${totalContacts.toLocaleString()}`));
      if (!pragmaEnded) {
        endBulkSQLiteImport(db, pragmaState);
        pragmaEnded = true;
      }
      process.exit(130);
    };
    process.once('SIGINT', sigintHandler);

    await new Promise((resolve, reject) => {
      pipeline.on('data', ({ value }) => {
        if (interrupted) return;
        totalCompaniesSeen++;

        const code = value?.ariregistri_kood;
        const sidevahendid = value?.yldandmed?.sidevahendid;
        if (!code || !Array.isArray(sidevahendid) || sidevahendid.length === 0) return;

        for (const s of sidevahendid) {
          const type = s?.liik;
          const val = s?.sisu;
          if (!type || !val) continue;

          batch.push({
            ariregistri_kood: String(code),
            type: String(type),
            type_group: normalizeContactTypeGroup(type),
            value: String(val),
            record_id: s?.kirje_id ?? null,
            end_date: s?.lopp_kpv ?? null,
          });
          totalContacts++;

          if (batch.length >= contactTxnBatchSize) {
            try {
              insertBatch(batch);
            } catch {
              // ignore bad rows; UNIQUE may conflict, and some values may be malformed
            }
            batch = [];

            const now = Date.now();
            const elapsed = (now - lastSpeedCheck) / 1000;
            if (elapsed >= 0.5) {
              const speed = Math.round((totalContacts - lastSpeedContacts) / elapsed);
              impBar.update(totalContacts, { speed });
              lastSpeedCheck = now;
              lastSpeedContacts = totalContacts;
            } else {
              impBar.update(totalContacts);
            }
          }
        }
      });

      pipeline.on('error', reject);
      pipeline.on('end', resolve);
    });

    if (batch.length > 0) {
      try {
        insertBatch(batch);
      } catch {
        // ignore
      }
    }

    impBar.update(totalContacts);
    impBar.stop();
    process.removeListener('SIGINT', sigintHandler);

    process.stdout.write(chalk.gray('  Building contact indexes...'));
    rebuildContactIndexes(db);
    console.log(chalk.green(' done'));
  } finally {
    if (!pragmaEnded) {
      endBulkSQLiteImport(db, pragmaState);
      pragmaEnded = true;
    }
  }

  const elapsedMs = Date.now() - startTime;
  setMeta(db, 'last_general_import', new Date().toISOString());
  setMeta(db, 'last_general_import_contacts', totalContacts);
  setMeta(db, 'last_general_import_duration_ms', elapsedMs);

  db.close();

  console.log(chalk.bold('\n── Summary ─────────────────────────────────────────'));
  console.log(`  ${chalk.green('✓')} Companies scanned : ${chalk.bold(totalCompaniesSeen.toLocaleString())}`);
  console.log(`  ${chalk.green('✓')} Contacts imported : ${chalk.bold(totalContacts.toLocaleString())}`);
  console.log(chalk.gray('─'.repeat(50)) + '\n');
}

