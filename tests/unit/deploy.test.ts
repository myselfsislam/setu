import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryOf, sheetFailure } from '../../src/lib/deploy.ts';

test('Q12: entryOf reads the built entry chunk; sheetFailure matrix', () => {
  assert.equal(entryOf('<head><script type="module" crossorigin src="/setu/assets/app-D8wZrnCK.js"></script></head>'), '/setu/assets/app-D8wZrnCK.js');
  assert.equal(entryOf('<script src="https://x.github.io/setu/assets/app-AB.js" type="module"></script>'), '/setu/assets/app-AB.js');
  assert.equal(entryOf('<p>offline page</p>'), null);
  assert.equal(sheetFailure(false, 1, 'new'), 'offline'); assert.equal(sheetFailure(true, 1, 'new'), 'stale');
  assert.equal(sheetFailure(true, 5, 'same'), 'failed'); assert.equal(sheetFailure(true, 1, 'unknown'), 'failed');
  assert.equal(sheetFailure(true, 2, 'unknown'), 'stale');
});
