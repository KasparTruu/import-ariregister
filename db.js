import Database from 'better-sqlite3';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS companies (
  ariregistri_kood                  TEXT PRIMARY KEY,
  nimi                              TEXT,
  ettevotja_oiguslik_vorm           TEXT,
  ettevotja_oigusliku_vormi_alaliik TEXT,
  kmkr_nr                           TEXT,
  ettevotja_staatus                 TEXT,
  ettevotja_staatus_tekstina        TEXT,
  ettevotja_esmakande_kpv           DATE,
  ettevotja_aadress                 TEXT,
  asukoht_ettevotja_aadressis       TEXT,
  asukoha_ehak_kood                 TEXT,
  asukoha_ehak_tekstina             TEXT,
  indeks_ettevotja_aadressis        TEXT,
  ads_adr_id                        TEXT,
  ads_ads_oid                       TEXT,
  ads_normaliseeritud_taisaadress   TEXT,
  teabesysteemi_link                TEXT,
  imported_at                       TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS contacts (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  ariregistri_kood  TEXT NOT NULL,
  type             TEXT NOT NULL,
  type_group       TEXT NOT NULL,
  value            TEXT NOT NULL,
  record_id        INTEGER,
  end_date         TEXT,
  imported_at      TEXT DEFAULT (datetime('now')),
  UNIQUE(ariregistri_kood, type, value)
);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);
`;

const COMPANY_INDEXES = [
  'CREATE INDEX IF NOT EXISTS idx_nimi     ON companies(nimi COLLATE NOCASE)',
  'CREATE INDEX IF NOT EXISTS idx_status  ON companies(ettevotja_staatus_tekstina)',
  'CREATE INDEX IF NOT EXISTS idx_county  ON companies(asukoha_ehak_tekstina)',
  'CREATE INDEX IF NOT EXISTS idx_staatus ON companies(ettevotja_staatus)',
];

const CONTACT_INDEXES = [
  'CREATE INDEX IF NOT EXISTS idx_contacts_company ON contacts(ariregistri_kood)',
  'CREATE INDEX IF NOT EXISTS idx_contacts_group   ON contacts(type_group)',
  'CREATE INDEX IF NOT EXISTS idx_contacts_value   ON contacts(value)',
];

const INDEXES = [...COMPANY_INDEXES, ...CONTACT_INDEXES];


const FAST_PRAGMAS = [
  'PRAGMA journal_mode=WAL',
  'PRAGMA synchronous=NORMAL',
  'PRAGMA cache_size=-65536',  
  'PRAGMA temp_store=MEMORY',
  'PRAGMA mmap_size=268435456', 
  'PRAGMA locking_mode=EXCLUSIVE',
];

export function openDb(dbPath) {
  const db = new Database(dbPath);
  for (const pragma of FAST_PRAGMAS) db.pragma(pragma.replace('PRAGMA ', ''));
  db.exec(SCHEMA);
  return db;
}

export function dropCompanyIndexes(db) {
  db.exec(`
    DROP INDEX IF EXISTS idx_nimi;
    DROP INDEX IF EXISTS idx_status;
    DROP INDEX IF EXISTS idx_county;
    DROP INDEX IF EXISTS idx_staatus;
  `);
}

export function dropContactIndexes(db) {
  db.exec(`
    DROP INDEX IF EXISTS idx_contacts_company;
    DROP INDEX IF EXISTS idx_contacts_group;
    DROP INDEX IF EXISTS idx_contacts_value;
  `);
}

/** Drop all secondary indexes (companies + contacts). Use {@link dropContactIndexes} for contact-only imports. */
export function dropIndexes(db) {
  dropCompanyIndexes(db);
  dropContactIndexes(db);
}

export function rebuildCompanyIndexes(db) {
  for (const idx of COMPANY_INDEXES) db.exec(idx);
}

export function rebuildContactIndexes(db) {
  for (const idx of CONTACT_INDEXES) db.exec(idx);
}

export function rebuildIndexes(db) {
  rebuildCompanyIndexes(db);
  rebuildContactIndexes(db);
}

/** Full refresh of contacts from General data (faster than INSERT OR REPLACE row-by-row). */
export function clearContactsTable(db) {
  db.exec('DELETE FROM contacts');
}

export function prepareBatchInsert(db) {
  return db.prepare(`
    INSERT OR REPLACE INTO companies (
      ariregistri_kood,
      nimi,
      ettevotja_oiguslik_vorm,
      ettevotja_oigusliku_vormi_alaliik,
      kmkr_nr,
      ettevotja_staatus,
      ettevotja_staatus_tekstina,
      ettevotja_esmakande_kpv,
      ettevotja_aadress,
      asukoht_ettevotja_aadressis,
      asukoha_ehak_kood,
      asukoha_ehak_tekstina,
      indeks_ettevotja_aadressis,
      ads_adr_id,
      ads_ads_oid,
      ads_normaliseeritud_taisaadress,
      teabesysteemi_link
    ) VALUES (
      @ariregistri_kood,
      @nimi,
      @ettevotja_oiguslik_vorm,
      @ettevotja_oigusliku_vormi_alaliik,
      @kmkr_nr,
      @ettevotja_staatus,
      @ettevotja_staatus_tekstina,
      @ettevotja_esmakande_kpv,
      @ettevotja_aadress,
      @asukoht_ettevotja_aadressis,
      @asukoha_ehak_kood,
      @asukoha_ehak_tekstina,
      @indeks_ettevotja_aadressis,
      @ads_adr_id,
      @ads_ads_oid,
      @ads_normaliseeritud_taisaadress,
      @teabesysteemi_link
    )
  `);
}

export function makeBatchTransaction(db, stmt) {
  return db.transaction((rows) => {
    for (const row of rows) stmt.run(row);
  });
}

/**
 * Snapshot + apply settings for fast bulk writes. Always pair with {@link endBulkSQLiteImport}.
 * Uses synchronous=OFF during loading (faster; less crash-safe until {@link endBulkSQLiteImport} runs).
 */
export function beginBulkSQLiteImport(db, profile = 'auto') {
  const sync = db.pragma('synchronous', { simple: true });
  const cacheSize = db.pragma('cache_size', { simple: true });
  const state = {
    synchronous: typeof sync === 'number' ? sync : 1,
    cache_size: typeof cacheSize === 'number' ? cacheSize : -65536,
  };

  db.pragma('synchronous=OFF');

  const p = String(profile || 'auto').toLowerCase();
  if (p === 'high') {
    db.pragma('cache_size=-262144');
  } else if (p !== 'low') {
    db.pragma('cache_size=-131072');
  }

  return state;
}

/** Restore durability settings after bulk import / index rebuild. */
export function endBulkSQLiteImport(db, state) {
  db.pragma(`synchronous=${state.synchronous}`);
  db.pragma(`cache_size=${state.cache_size}`);
}

export function setMeta(db, key, value) {
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, String(value));
}

export function getMeta(db, key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function getStats(db) {
  const total   = db.prepare('SELECT COUNT(*) as n FROM companies').get().n;
  const active  = db.prepare("SELECT COUNT(*) as n FROM companies WHERE ettevotja_staatus_tekstina = 'Registrisse kantud'").get().n;
  const deleted = db.prepare("SELECT COUNT(*) as n FROM companies WHERE ettevotja_staatus_tekstina = 'Kustutatud'").get().n;
  const counties = db.prepare(`
    SELECT asukoha_ehak_tekstina as county, COUNT(*) as n
    FROM companies
    WHERE asukoha_ehak_tekstina IS NOT NULL AND asukoha_ehak_tekstina != ''
    GROUP BY asukoha_ehak_tekstina
    ORDER BY n DESC
    LIMIT 10
  `).all();
  const lastImport = getMeta(db, 'last_import');
  const lastCount  = getMeta(db, 'last_import_count');
  const lastTime   = getMeta(db, 'last_import_duration_ms');
  return { total, active, deleted, counties, lastImport, lastCount, lastTime };
}

export function searchCompanies(db, { name, status, county, contact, contactType, limit = 20 }) {
  const parsedLimit = Number(limit);
  const safeLimit =
    Number.isFinite(parsedLimit) && parsedLimit > 0
      ? Math.min(Math.floor(parsedLimit), 9_999_999)
      : 20;

  const conditions = [];
  const params = [];
  const normalizedContactType = contactType ? String(contactType).toLowerCase() : null;

  if (name) {
    conditions.push("nimi LIKE ?");
    params.push(`%${name}%`);
  }
  if (status) {
    conditions.push("ettevotja_staatus_tekstina LIKE ?");
    params.push(`%${status}%`);
  }
  if (county) {
    conditions.push("asukoha_ehak_tekstina LIKE ?");
    params.push(`%${county}%`);
  }
  if (contact || normalizedContactType) {
    const contactNeedle = contact ? `%${contact}%` : null;
    const contactSubConditions = [];
    if (contactNeedle) {
      contactSubConditions.push('contacts.value LIKE ?');
      params.push(contactNeedle);
    }
    if (normalizedContactType) {
      contactSubConditions.push('contacts.type_group = ?');
      params.push(normalizedContactType);
    }

    const contactsExists = `EXISTS (
      SELECT 1 FROM contacts
      WHERE contacts.ariregistri_kood = companies.ariregistri_kood
        AND ${contactSubConditions.join(' AND ')}
    )`;

    const allowsWebsiteFromCompanyLink =
      !normalizedContactType || normalizedContactType === 'website';

    if (allowsWebsiteFromCompanyLink) {
      const websiteCondition = contactNeedle
        ? 'companies.teabesysteemi_link LIKE ?'
        : "(companies.teabesysteemi_link IS NOT NULL AND companies.teabesysteemi_link != '')";
      if (contactNeedle) params.push(contactNeedle);
      conditions.push(`(${contactsExists} OR ${websiteCondition})`);
    } else {
      conditions.push(contactsExists);
    }
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `
    SELECT
      companies.*,
      (
        SELECT contacts.value
        FROM contacts
        WHERE contacts.ariregistri_kood = companies.ariregistri_kood
          AND contacts.type_group = 'email'
        ORDER BY contacts.id DESC
        LIMIT 1
      ) AS email,
      COALESCE(
        (
          SELECT contacts.value
          FROM contacts
          WHERE contacts.ariregistri_kood = companies.ariregistri_kood
            AND contacts.type_group = 'website'
          ORDER BY contacts.id DESC
          LIMIT 1
        ),
        companies.teabesysteemi_link
      ) AS website
    FROM companies
    ${where}
    LIMIT ${safeLimit}
  `;
  return db.prepare(sql).all(...params);
}

export function prepareContactInsert(db) {
  return db.prepare(`
    INSERT OR REPLACE INTO contacts (
      ariregistri_kood,
      type,
      type_group,
      value,
      record_id,
      end_date
    ) VALUES (
      @ariregistri_kood,
      @type,
      @type_group,
      @value,
      @record_id,
      @end_date
    )
  `);
}

const CONTACT_INSERT_COLS = [
  'ariregistri_kood',
  'type',
  'type_group',
  'value',
  'record_id',
  'end_date',
];

const CONTACT_INSERT_PLACEHOLDER_ROW = '(?,?,?,?,?,?)';

/** Stay under SQLITE_MAX_VARIABLE_NUMBER (6 placeholders per row; typical build max 32766). */
export const CONTACT_INSERT_CHUNK_ROWS = 5_400;

function buildContactsBulkInsertSql(rowCount, conflictClause) {
  const tuples = Array.from({ length: rowCount }, () => CONTACT_INSERT_PLACEHOLDER_ROW).join(',');
  return `${conflictClause} INTO contacts (${CONTACT_INSERT_COLS.join(', ')}) VALUES ${tuples}`;
}

function flattenContactRowsRange(rows, start, end) {
  const sliceLen = end - start;
  const flat = new Array(sliceLen * 6);
  let j = 0;
  for (let i = start; i < end; i++) {
    const r = rows[i];
    flat[j++] = r.ariregistri_kood;
    flat[j++] = r.type;
    flat[j++] = r.type_group;
    flat[j++] = r.value;
    flat[j++] = r.record_id;
    flat[j++] = r.end_date;
  }
  return flat;
}

/**
 * One SQLite transaction wrapping chunked multi-row INSERTs.
 * Use `INSERT OR IGNORE` after {@link clearContactsTable} (fast); use `INSERT OR REPLACE` for upsert semantics.
 */
export function makeContactsInsertTransaction(
  db,
  { conflict = 'ignore' } = {},
) {
  const conflictClause = conflict === 'replace' ? 'INSERT OR REPLACE' : 'INSERT OR IGNORE';
  const chunk = CONTACT_INSERT_CHUNK_ROWS;
  const fullStmt = db.prepare(buildContactsBulkInsertSql(chunk, conflictClause));

  return db.transaction((rows) => {
    const n = rows.length;
    let i = 0;
    while (i + chunk <= n) {
      fullStmt.run(...flattenContactRowsRange(rows, i, i + chunk));
      i += chunk;
    }
    if (i < n) {
      const tailLen = n - i;
      db.prepare(buildContactsBulkInsertSql(tailLen, conflictClause)).run(
        ...flattenContactRowsRange(rows, i, n),
      );
    }
  });
}

export function getByCode(db, code) {
  return db.prepare('SELECT * FROM companies WHERE ariregistri_kood = ?').get(code);
}
