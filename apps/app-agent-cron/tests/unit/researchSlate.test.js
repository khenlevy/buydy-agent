import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readBook, writeBook } from '../../src/picksFile.js';
import { recordSlate } from '../../src/researchSlate.js';

describe('research slate', () => {
  it('writes the picks and drops an occupied name from the book', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buydy-slate-'));
    writeBook(
      {
        positions: [],
        orders: [],
        candidates: [
          { symbol: 'HAL.AS', score: 9 },
          { symbol: 'AAA.US', score: 2 },
        ],
        sales: [{ symbol: 'OLD' }],
        readiness: { symbol: 'HAL.AS' },
      },
      dir,
    );
    const recorded = recordSlate({
      dir,
      occupied: ['HAL.AS'],
      allowEmpty: true,
      slate: {
        opportunities: [{ symbol: 'AAA.US', score: 2 }],
        dropped: [],
      },
    });
    assert.deepEqual(recorded.boardSymbols, ['AAA.US']);
    const book = readBook(dir);
    assert.deepEqual(book.candidates, [{ symbol: 'AAA.US', score: 2 }]);
    assert.equal(book.readiness, null);
    assert.equal(book.sales[0].symbol, 'OLD');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
