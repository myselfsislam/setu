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

test('L-15b failedChunkUrl: same-origin /assets/*.js from Chromium and Firefox messages only', async () => {
  const { failedChunkUrl } = await import('../../src/lib/deploy.ts');
  const o = 'https://myselfsislam.github.io';
  const u = o + '/setu/assets/IsaSheet-D7lRAgPE.js';
  assert.equal(failedChunkUrl(new TypeError('Failed to fetch dynamically imported module: ' + u), o), u);
  assert.equal(failedChunkUrl(new TypeError('error loading dynamically imported module: ' + u), o), u);
  assert.equal(failedChunkUrl(new TypeError('Importing a module script failed.'), o), null);           // WebKit: no URL
  assert.equal(failedChunkUrl(new TypeError('Failed to fetch dynamically imported module: https://evil.example/setu/assets/x.js'), o), null);
  assert.equal(failedChunkUrl(new TypeError('Failed to fetch dynamically imported module: ' + o + '/setu/legacy.html'), o), null);
  assert.equal(failedChunkUrl({ message: 42 }, o), null);
  assert.equal(failedChunkUrl(undefined, o), null);
});
