import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { githubNotes, parseChangelog, websiteJson } from '../scripts/release-notes.mjs';
import { draftWithCodex, evidence, prepareNotes, prependRelease } from '../scripts/release-prepare-notes.mjs';

const source = '# Changelog\n\n## 1.9.0\n\n**Better reports** · 2020-01-01\n\n- Export a report.\n';
const draft = {
  title: 'More accurate totals',
  changes: ['Compare periods with missing observations.'],
  sections: [{ heading: 'Fixes', items: ['Keep zeroes distinct from missing values.'] }],
};
const json = JSON.stringify(draft);
const version = '1.10.0';
const date = '2020-02-29';
const candidate = {
  name: '@sonnivasquez/gsc-mcp', version, repository: 'sonnivasquez/gsc-mcp',
  sourceCommit: 'a'.repeat(40), sha256: 'b'.repeat(64),
};

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'gsc-release-notes-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.mkdirSync(path.join(cwd, 'web/src/data'), { recursive: true });
  const write = (name, value) => fs.writeFileSync(path.join(cwd, name), value);
  const read = name => fs.readFileSync(path.join(cwd, name), 'utf8');
  write('CHANGELOG.md', source);
  write('package.json', JSON.stringify({ version }));
  return { cwd, read, write };
}

test('one English draft feeds Markdown, website highlights and only the matching GitHub section', () => {
  const text = prependRelease(source, version, date, json);
  assert.ok(text.endsWith(source.slice('# Changelog\n\n'.length)));
  const web = JSON.parse(websiteJson(text.replaceAll('\n', '\r\n'), version));
  assert.deepEqual(web[0], { version, date, github: true, title: draft.title, changes: draft.changes });
  assert.equal(web[1].version, '1.9.0');
  const note = githubNotes(text + '\n', candidate);
  assert.ok(note.includes(draft.changes[0]) && note.includes(draft.sections[0].items[0]));
  assert.ok(note.includes(candidate.sourceCommit) && note.includes(candidate.sha256));
  assert.ok(!note.includes('Export a report'));
  assert.throws(() => githubNotes(text, { ...candidate, version: '1.9.0' }), /package.json/);
});

test('rejects invalid order, duplicate versions, malformed dates and invalid drafts', () => {
  for (const bad of ['1.9.0', '1.8.0', '2.0.0-rc.1', '02.0.0']) {
    assert.throws(() => prependRelease(source, bad, date, json));
  }
  for (const bad of ['2020-02-30', '2020-13-01', '2019-12-31']) {
    assert.throws(() => prependRelease(source, version, bad, json));
  }
  assert.throws(() => parseChangelog(source + source.slice('# Changelog\n\n'.length)));
  for (const bad of [
    { title: ' ' }, { title: 'Line\n## 9.9.9' }, { changes: [] }, { changes: ['a', 'a'] },
    { changes: ['[click](https://example.com)'] }, { changes: ['<script>'] },
    { changes: ['a'.repeat(281)] }, { changes: ['one', 'two', 'three', 'four', 'five', 'six'] },
    { sections: [{ heading: 'Fixes', items: ['a\n## 9.9.9'] }] },
    { sections: [{ heading: 'Other', items: ['unknown'] }] },
    { sections: [draft.sections[0], draft.sections[0]] },
  ]) assert.throws(() => prependRelease(source, version, date, JSON.stringify({ ...draft, ...bad })));
  assert.throws(() => prependRelease(source, version, date, 'oops'), /draft JSON/);
});

test('prepare runs once, check detects text drift and sync repairs the generated file offline', t => {
  const { cwd, read, write } = fixture(t);
  const file = 'web/src/data/releases.json';
  let calls = 0;
  const generate = previous => { calls++; assert.equal(previous, '1.9.0'); return json; };
  prepareNotes(['prepare'], { cwd, generate });
  const text = read('CHANGELOG.md');
  const web = read(file);
  prepareNotes(['prepare'], { cwd, generate });
  assert.equal(calls, 1);
  assert.equal(read('CHANGELOG.md'), text);
  write(file, web.replace(draft.title, 'Stale'));
  assert.throws(() => prepareNotes(['check'], { cwd }), /Stale website/);
  assert.ok(read(file).includes('Stale'));
  prepareNotes(['sync'], { cwd });
  prepareNotes(['check'], { cwd });
  assert.equal(read(file), web);
});

test('stdin runs without a model and invalid output or concurrent edits leave history intact', t => {
  const { cwd, read, write } = fixture(t);
  const generate = () => assert.fail('No model expected');
  assert.throws(() => prepareNotes(['prepare', '--stdin'], { cwd, generate, stdin: () => '{}' }));
  assert.equal(read('CHANGELOG.md'), source);
  assert.throws(() => prepareNotes(['prepare'], { cwd, generate: () => {
    write('CHANGELOG.md', source + '\n');
    return json;
  } }), /changed while drafting/);
  assert.equal(read('CHANGELOG.md'), source + '\n');
  prepareNotes(['prepare', '--stdin'], { cwd, generate, stdin: () => json });
  assert.equal(parseChangelog(read('CHANGELOG.md'))[0].version, version);
});

test('Codex gets data on stdin, a strict schema, read-only sandbox and no publisher credentials', () => {
  let cwd;
  const raw = draftWithCodex({ commits: 'example' }, (bin, args, options) => {
    assert.equal(bin, 'codex');
    assert.ok(args.includes('--ephemeral') && args.includes('--ignore-user-config'));
    assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
    assert.ok(options.input.includes('English only') && options.input.includes('example'));
    assert.ok(!('GH_TOKEN' in options.env) && !('NPM_ID_TOKEN' in options.env));
    cwd = options.cwd;
    const schema = JSON.parse(fs.readFileSync(path.join(cwd, args[args.indexOf('--output-schema') + 1])));
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.required, ['title', 'changes', 'sections']);
    return { status: 0, stdout: json };
  });
  assert.equal(raw, json);
  assert.ok(!fs.existsSync(cwd));
  assert.throws(() => draftWithCodex({}, () => ({ status: 1 })), /Codex failed/);
});

test('draft evidence starts at the previous tag and omits working files and generated data', t => {
  const { cwd, write } = fixture(t);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com',
    '-c', 'commit.gpgSign=false', '-c', 'tag.gpgSign=false', ...args], { cwd, stdio: 'pipe' });
  git('init', '-q');
  git('add', 'package.json');
  git('commit', '-qm', 'Old release');
  git('tag', 'v1.9.0');
  assert.throws(() => evidence('1.9.0', cwd), /new commits/);
  write('README.md', 'New feature\n');
  write('web/src/data/releases.json', 'Generated content\n');
  git('add', '-f', 'README.md', 'web/src/data/releases.json');
  git('commit', '-qm', 'Document the new feature (#42)');
  write('README.md', 'Private edit\n');
  const data = evidence('1.9.0', cwd);
  assert.match(data.commits, /#42/);
  assert.doesNotMatch(data.commits, /Old release/);
  assert.match(data.changes, /New feature/);
  assert.doesNotMatch(data.changes, /Generated content|Private edit/);
});
