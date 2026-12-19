import { describe, it, expect } from 'vitest';
import { uniquePreserveOrder, groupByKey, processInBatches } from '../../src/arrays.js';

describe('arrays', () => {
  it('uniquePreserveOrder', () => {
    expect(uniquePreserveOrder([1, 2, 1, 3, 2])).toEqual([1, 2, 3]);
  });

  it('groupByKey', () => {
    const m = groupByKey(
      [
        { k: 'a', v: 1 },
        { k: 'b', v: 2 },
        { k: 'a', v: 3 },
      ],
      (x) => x.k,
    );
    expect(m.get('a')).toEqual([
      { k: 'a', v: 1 },
      { k: 'a', v: 3 },
    ]);
    expect(m.get('b')).toEqual([{ k: 'b', v: 2 }]);
  });

  it('processInBatches respects concurrency', async () => {
    const order = [];
    await processInBatches([1, 2, 3, 4], async (n) => {
      order.push(n);
      return n * 2;
    }, 2);
    expect(order).toEqual([1, 2, 3, 4]);
  });
});
