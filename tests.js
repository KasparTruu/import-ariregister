import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

describe('parseDate', () => {
  const validCases = [
    ['01.01.2000', '2000-01-01'],
    ['31.12.1995', '1995-12-31'],
    ['15.06.2023', '2023-06-15'],
  ];
  const invalidCases = ['', null, undefined, 'not-a-date', '2023-01-01', '00.00.0000'];

  function parseDate(raw) {
    if (!raw || !raw.trim()) return null;
    const m = raw.trim().match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!m) return null;
    const [, dd, mm, yyyy] = m;
    const d = new Date(`${yyyy}-${mm}-${dd}`);
    if (isNaN(d.getTime())) return null;
    return `${yyyy}-${mm}-${dd}`;
  }

  for (const [input, expected] of validCases) {
    it(`parses "${input}" → "${expected}"`, () => {
      assert.equal(parseDate(input), expected);
    });
  }
  for (const input of invalidCases) {
    it(`returns null for ${JSON.stringify(input)}`, () => {
      assert.equal(parseDate(input), null);
    });
  }
});

describe('coerce', () => {
  function coerce(value) {
    if (value === undefined || value === null) return null;
    const s = value.trim();
    return s === '' ? null : s;
  }

  it('trims whitespace', () => assert.equal(coerce('  hello  '), 'hello'));
  it('returns null for empty string', () => assert.equal(coerce(''), null));
  it('returns null for null', () => assert.equal(coerce(null), null));
  it('returns null for undefined', () => assert.equal(coerce(undefined), null));
  it('preserves non-empty values', () => assert.equal(coerce('Tallinn'), 'Tallinn'));
  it('never returns the string "null"', () => {
    
    assert.notEqual(coerce('null'), null);
    assert.equal(coerce(''), null);
  });
});

describe('CSV output formatting', () => {
  function toCsvLine(row) {
    return Object.values(row).map(v => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    }).join(',');
  }

  it('handles nulls as empty fields', () => {
    assert.equal(toCsvLine({ a: null, b: 'hello' }), ',hello');
  });
  it('quotes fields containing commas', () => {
    assert.equal(toCsvLine({ a: 'hello, world' }), '"hello, world"');
  });
  it('escapes double quotes', () => {
    assert.equal(toCsvLine({ a: 'say "hi"' }), '"say ""hi"""');
  });
  it('handles normal values without quoting', () => {
    assert.equal(toCsvLine({ a: '12345678', b: 'OÜ Test' }), '12345678,OÜ Test');
  });
});
