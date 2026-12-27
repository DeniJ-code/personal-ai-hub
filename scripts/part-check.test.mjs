import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  splitParts,
  touchedInFile,
  partOfPath,
  titleParts,
  strayInClosedFolder,
  realAddresses,
} from './part-check.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'part-check.mjs');

const README = `# Portfolio

Words about the author.

| Project | What it is |
|---|---|
| [alpha](#alpha) | The first tool |
| [Beta App](#beta-app) | The second tool |

<!-- part:alpha -->
## alpha

The story of alpha.
<!-- /part:alpha -->

<!-- part:beta-app rows="Beta App|Zweites Werkzeug" -->
## Beta App

The story of beta.
<!-- /part:beta-app -->

## Checks

| Project | Result |
|---|---|
| alpha | 3 tests pass |
| Beta App, closed | 9 tests pass |

## Deutsch

- **alpha**: das erste Werkzeug.
- **Zweites Werkzeug**: das zweite.
`;

const touched = (next) => [...touchedInFile(README, next)].sort();

test('a file without marks is all common', () => {
  const { parts, skeleton, errors } = splitParts('# Title\n\nText.\n');
  assert.equal(parts.size, 0);
  assert.deepEqual(skeleton, ['# Title', 'Text.']);
  assert.deepEqual(errors, []);
});

test('blocks and rows go to their part, the rest stays common', () => {
  const { parts, skeleton, errors } = splitParts(README);
  assert.deepEqual(errors, []);
  assert.deepEqual([...parts.keys()].sort(), ['alpha', 'beta-app']);
  assert.ok(parts.get('alpha').includes('| [alpha](#alpha) | The first tool |'));
  assert.ok(parts.get('alpha').includes('- **alpha**: das erste Werkzeug.'));
  assert.ok(parts.get('beta-app').includes('| Beta App, closed | 9 tests pass |'));
  assert.ok(parts.get('beta-app').includes('- **Zweites Werkzeug**: das zweite.'));
  assert.ok(skeleton.includes('| Project | What it is |'));
  assert.ok(skeleton.includes('<part:alpha>'));
  assert.ok(!skeleton.includes('The story of alpha.'));
});

test('a change inside a block touches only that part', () => {
  assert.deepEqual(touched(README.replace('The story of beta.', 'A better story.')), ['beta-app']);
});

test('a change of a row touches only the part the row names', () => {
  assert.deepEqual(touched(README.replace('3 tests pass', '4 tests pass')), ['alpha']);
  assert.deepEqual(touched(README.replace('das zweite.', 'das bessere.')), ['beta-app']);
});

test('a change of the common text is reported as portfolio', () => {
  assert.deepEqual(touched(README.replace('Words about the author.', 'Other words.')), ['portfolio']);
  assert.deepEqual(touched(README.replace('| Project | Result |', '| Tool | Result |')), ['portfolio']);
});

test('a new block with its rows touches only the new part', () => {
  const next = README
    .replace('<!-- part:beta-app', '<!-- part:gamma -->\n## gamma\n\nNew.\n<!-- /part:gamma -->\n\n<!-- part:beta-app')
    .replace('| alpha | 3 tests pass |', '| alpha | 3 tests pass |\n| gamma | 1 test passes |');
  assert.deepEqual(touched(next), ['gamma']);
});

test('moving a block is a change of the common part', () => {
  const alpha = '<!-- part:alpha -->\n## alpha\n\nThe story of alpha.\n<!-- /part:alpha -->\n\n';
  const beta = README.slice(README.indexOf('<!-- part:beta-app'), README.indexOf('## Checks'));
  const next = README.replace(alpha, '').replace(beta, beta + alpha);
  assert.deepEqual(touched(next), ['portfolio']);
});

test('removing a block is a change of the common part', () => {
  const block = README.slice(README.indexOf('<!-- part:alpha -->'), README.indexOf('<!-- part:beta-app'));
  assert.deepEqual(touched(README.replace(block, '')), ['alpha', 'portfolio']);
});

test('a block cannot swallow common text', () => {
  const next = README
    .replace('<!-- /part:beta-app -->\n', '')
    .replace('| Beta App, closed | 9 tests pass |', '| Beta App, closed | 9 tests pass |\n<!-- /part:beta-app -->');
  assert.ok(touched(next).includes('portfolio'));
});

test('broken marks are errors', () => {
  assert.match(splitParts('<!-- part:a -->\ntext\n').errors[0], /never closed/);
  assert.match(splitParts('<!-- /part:a -->\n').errors[0], /closes nothing/);
  assert.match(splitParts('<!-- part:a -->\n<!-- part:b -->\n<!-- /part:b -->\n').errors[0], /opens inside/);
});

test('two parts cannot claim the same row name', () => {
  const text = '<!-- part:a rows="Same" -->\n<!-- /part:a -->\n<!-- part:b rows="Same" -->\n<!-- /part:b -->\n';
  assert.match(splitParts(text).errors[0], /claimed by a and by b/);
});

test('paths: a folder is a part, an image belongs to the part it is named after', () => {
  const known = new Set(['alpha', 'beta-app']);
  assert.equal(partOfPath('alpha/src/app.mjs', known), 'alpha');
  assert.equal(partOfPath('new-thing/README.md', known), 'new-thing');
  assert.equal(partOfPath('docs/img/beta-app.webp', known), 'beta-app');
  assert.equal(partOfPath('docs/img/peg.svg', known), 'portfolio');
  assert.equal(partOfPath('docs/style.css', known), 'portfolio');
  assert.equal(partOfPath('CLAUDE.md', known), 'portfolio');
  assert.equal(partOfPath('.github/workflows/ci.yml', known), 'portfolio');
  assert.equal(partOfPath('scripts/part-check.mjs', known), 'portfolio');
});

test('titles name their parts', () => {
  assert.deepEqual(titleParts('Tajwid site: works offline'), ['tajwid-site']);
  assert.deepEqual(titleParts('gym-tracker, telegram-hub: fix npm test'), ['gym-tracker', 'telegram-hub']);
  assert.deepEqual(titleParts('Portfolio: mark the parts'), ['portfolio']);
  assert.equal(titleParts('Fix a typo'), null);
  assert.equal(titleParts('Moneyflowr:'), null);
});

test('a closed project folder holds a README and screens only', () => {
  assert.equal(strayInClosedFolder('moneyflowr/README.md'), false);
  assert.equal(strayInClosedFolder('moneyflowr/shots/01-home.webp'), false);
  assert.equal(strayInClosedFolder('moneyflowr/src/main.go'), true);
  assert.equal(strayInClosedFolder('moneyflowr/shots/raw/01.png'), true);
  assert.equal(strayInClosedFolder('gym-tracker/server.mjs'), false);
  assert.equal(strayInClosedFolder('docs/style.css'), false);
  assert.equal(strayInClosedFolder('README.md'), false);
});

test('invented addresses pass, any other address is reported', () => {
  const real = ['someone', 'mail.de'].join('@');
  const text = `user@example.com lernen@sandbox.local noreply@anthropic.com ${real}`;
  assert.deepEqual(realAddresses(text), [real]);
});

// From here on: the command itself, against a small repository made for the test.

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'part-check-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const commit = (title, mail = 'noreply@example.com') => {
    git('add', '-A');
    git('-c', 'user.name=Test', '-c', `user.email=${mail}`, 'commit', '-q', '-m', title);
  };
  git('init', '-q', '-b', 'main');
  write('README.md', README);
  write('gym-tracker/app.mjs', 'export const a = 1;\n');
  write('beta-app/README.md', '# Beta App\n');
  commit('Portfolio: start');
  git('tag', 'base');
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' });
  return { dir, write, commit, run };
}

test('command: a commit inside its own part passes', (t) => {
  const r = repo();
  t.after(() => rmSync(r.dir, { recursive: true, force: true }));
  r.write('README.md', README.replace('The story of beta.', 'A better story.'));
  r.write('beta-app/shots/01-home.webp', 'image');
  r.commit('Beta App: tell the better story');
  const out = r.run('--as', 'beta-app', 'base..HEAD');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /changes: beta-app/);
});

test('command: a commit that reaches into another part fails', (t) => {
  const r = repo();
  t.after(() => rmSync(r.dir, { recursive: true, force: true }));
  r.write('README.md', README.replace('The story of alpha.', 'Rewritten by a stranger.'));
  r.commit('Beta App: tell the better story');
  const out = r.run('base..HEAD');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /the title names beta-app, but the commit also changes alpha/);
});

test('command: the common part needs the title Portfolio', (t) => {
  const r = repo();
  t.after(() => rmSync(r.dir, { recursive: true, force: true }));
  r.write('README.md', README.replace('Words about the author.', 'Other words.'));
  r.commit('Beta App: polish');
  assert.equal(r.run('base..HEAD').status, 1);

  const s = repo();
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  s.write('README.md', README.replace('Words about the author.', 'Other words.'));
  s.commit('Portfolio: new words about the author');
  assert.equal(s.run('base..HEAD').status, 0);
  const narrow = s.run('--as', 'beta-app', 'base..HEAD');
  assert.equal(narrow.status, 0);
  assert.match(narrow.stdout, /note: \w+ is a Portfolio commit \(changes: portfolio\)\. The common part needs Deni's yes\./);
});

test('command: --as refuses a commit of another part, whatever its title says', (t) => {
  const r = repo();
  t.after(() => rmSync(r.dir, { recursive: true, force: true }));
  r.write('README.md', README.replace('The story of alpha.', 'A new story.'));
  r.commit('alpha: a new story');
  assert.equal(r.run('base..HEAD').status, 0);
  const out = r.run('--as', 'beta-app', 'base..HEAD');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /outside beta-app, this commit changes alpha/);
});

test('command: a title without a part fails', (t) => {
  const r = repo();
  t.after(() => rmSync(r.dir, { recursive: true, force: true }));
  r.write('gym-tracker/app.mjs', 'export const a = 2;\n');
  r.commit('Fix the constant');
  const out = r.run('base..HEAD');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /must start with the name of its part/);
});

test('command: code in a closed project folder fails', (t) => {
  const r = repo();
  t.after(() => rmSync(r.dir, { recursive: true, force: true }));
  r.write('beta-app/src/main.go', 'package main\n');
  r.commit('Beta App: add a file');
  const out = r.run('base..HEAD');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /beta-app\/src\/main\.go: a closed project holds only/);
});

test('command: a private address in a commit or in the text fails', (t) => {
  const real = ['someone', 'mail.de'].join('@');
  const r = repo();
  t.after(() => rmSync(r.dir, { recursive: true, force: true }));
  r.write('README.md', README.replace('The story of alpha.', `Write to ${real}.`));
  r.commit('alpha: add a contact', real);
  const out = r.run('base..HEAD');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /carries the address/);
  assert.match(out.stderr, /adds the address/);
});

test('command: no new commits is fine, a wrong range is a wrong call', (t) => {
  const r = repo();
  t.after(() => rmSync(r.dir, { recursive: true, force: true }));
  const none = r.run('base..HEAD');
  assert.equal(none.status, 0);
  assert.match(none.stdout, /No new commits/);
  assert.equal(r.run('nowhere..HEAD').status, 2);
});
