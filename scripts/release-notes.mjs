import assert from 'node:assert/strict';

const stable = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const npmOnly = new Set(['0.1.0', '1.0.0']);

export function newer(version, previous) {
  assert.ok(stable.test(version) && stable.test(previous), 'Expected a stable release version');
  const parts = previous.split('.');
  for (const [i, value] of version.split('.').entries()) {
    if (value !== parts[i]) return BigInt(value) > BigInt(parts[i]);
  }
  return false;
}

function plain(value, limit) {
  return typeof value === 'string' && value.length > 0 && value.length <= limit &&
    value === value.trim() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>\x60*\[\]@]|https?:\/\//u.test(value);
}

// Each H2 owns one release. The opening list is the web summary. Everything
// after it stays in the repository and the corresponding GitHub release.
export function parseChangelog(markdown, version) {
  const [header, ...entries] = markdown.replaceAll('\r\n', '\n').trimEnd().split(/^## /m);
  assert.ok(header === '# Changelog\n\n' && entries.length, 'Missing changelog header or releases');
  let previous;
  const releases = entries.map(entry => {
    const [current, ...lines] = entry.trimEnd().split('\n');
    assert.ok(stable.test(current) && lines[0] === '', 'Invalid changelog version or missing blank line');
    const body = lines.join('\n').trim();
    const [heading, summary, ...details] = body.split('\n\n');
    const [, title, date] = /^\*\*(.+)\*\* · (\d{4}-\d{2}-\d{2})$/.exec(heading) ?? [];
    assert.ok(plain(title, 100), 'Expected a short release title');
    assert.ok(Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date,
      'Invalid release date');
    if (previous) {
      assert.ok(newer(previous.version, current), 'Release versions must be unique and newest first');
      assert.ok(previous.date >= date, 'Release dates must be newest first');
    }
    previous = { version: current, date };
    const changes = (summary ?? '').split('\n').map(line => {
      assert.ok(line.startsWith('- ') && plain(line.slice(2), 280), 'Expected a plain-text highlight');
      return line.slice(2);
    });
    assert.ok(changes.length <= 5 && new Set(changes).size === changes.length, 'Expected 1–5 distinct highlights');
    assert.ok(!details.length || details[0].startsWith('### '), 'Expected a details heading');
    assert.ok(!/^#{1,2}(?:\s|$)/m.test(body) && Buffer.byteLength(body) < 60000, 'Invalid release body');
    return { version: current, date, github: !npmOnly.has(current), title, changes, body };
  });
  if (version !== undefined) assert.equal(releases[0].version, version, 'Latest notes must match package.json');
  return releases;
}

export function websiteJson(markdown, version) {
  const entries = parseChangelog(markdown, version).map(({ body, ...summary }) => summary);
  return JSON.stringify(entries, null, 2) + '\n';
}

export function githubNotes(markdown, candidate) {
  const { name, version, repository, sourceCommit, sha256 } = candidate;
  const [{ body }] = parseChangelog(markdown, version);
  const root = 'https://github.com/' + repository + '/blob/' + sourceCommit;
  const notes = body.replaceAll('](docs/', '](' + root + '/docs/');
  return name + ' ' + version + '\n\n' + notes + '\n\n' +
    '[Full changelog](' + root + '/CHANGELOG.md)\n\n' +
    'Source commit: ' + sourceCommit + '\nTarball SHA-256: ' + sha256 + '\n';
}
