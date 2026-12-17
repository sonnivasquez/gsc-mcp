import test from 'node:test';
import assert from 'node:assert/strict';
import { lstatSync, readFileSync } from 'node:fs';
import { PACKAGE_DOCS } from '../scripts/ci-changed.mjs';

// This check runs before npm ci. Keep it independent of dist and node_modules.
const root = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
for (const name of PACKAGE_DOCS) {
  test(`required package document ${name} is listed, present and nonempty`, () => {
    assert.ok(pkg.files.includes(name), `Missing from package.json files: ${name}`);
    const file = new URL(name, root);
    assert.ok(lstatSync(file, { throwIfNoEntry: false })?.isFile(), `Missing regular file: ${name}`);
    assert.ok(readFileSync(file, 'utf8').trim().length > 0, `Empty package document: ${name}`);
  });
}
