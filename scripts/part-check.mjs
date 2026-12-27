#!/usr/bin/env node
// Each project owns one part of this portfolio. This check reads every new
// commit and reports a commit that changes a part its title does not name.
//
//   node scripts/part-check.mjs                    commits that origin/main does not have yet
//   node scripts/part-check.mjs --as tajwid-site   the same, and every commit must stay inside that one part;
//                                                  a commit titled "Portfolio: ..." is pointed out, not refused
//   node scripts/part-check.mjs abc123..HEAD       any git range
//
// A part is: the block between <!-- part:NAME --> and <!-- /part:NAME --> in
// README.md and docs/index.html, the table and list rows in README.md that
// start with the part's name, the folder NAME/ and the image docs/img/NAME.*.
// Everything else is the common part. Its name in a commit title is "Portfolio".
//
// Exit code 0: nothing found. 1: findings, one per line. 2: wrong call.

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const COMMON = 'portfolio';
const SPLIT_FILES = new Set(['README.md', 'docs/index.html']);
// Folders that belong to no project.
const COMMON_DIRS = new Set(['docs', 'scripts', '.github']);
// Folders whose code is public. Every other project folder is closed: it may
// hold README.md and shots/*.webp, nothing else. Adding a name here publishes
// code, so it needs Deni's yes.
const OPEN_DIRS = new Set(['learning-companion', 'gym-tracker', 'telegram-hub']);
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

const OPEN = /^\s*<!--\s*part:([a-z0-9][a-z0-9-]*)(?:\s+rows="([^"]*)")?\s*-->\s*$/;
const CLOSE = /^\s*<!--\s*\/part:([a-z0-9][a-z0-9-]*)\s*-->\s*$/;

const norm = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ');

// The name a table row or a list row starts with, or null for any other line.
function rowName(line) {
  let m = /^\|\s*([^|]+?)\s*\|/.exec(line);
  if (!m) m = /^[-*]\s+\*\*([^*]+)\*\*/.exec(line);
  if (!m) return null;
  return norm(m[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`]/g, ''));
}

// Splits a file into the lines of each part and the common rest.
// `skeleton` is the common text with a placeholder where each block stands, so
// moving, removing or stretching a block shows up as a change of the common part.
export function splitParts(text) {
  const lines = text.split('\n');
  const errors = [];
  const rows = new Map();
  const claim = (name, id) => {
    const key = norm(name);
    if (!key) return;
    if (rows.has(key) && rows.get(key) !== id) {
      errors.push(`the row name "${key}" is claimed by ${rows.get(key)} and by ${id}`);
    }
    rows.set(key, id);
  };
  for (const line of lines) {
    const m = OPEN.exec(line);
    if (!m) continue;
    claim(m[1], m[1]);
    claim(m[1].replace(/-/g, ' '), m[1]);
    for (const name of (m[2] || '').split('|')) claim(name, m[1]);
  }

  const parts = new Map();
  const skeleton = [];
  const add = (id, line) => {
    if (!parts.has(id)) parts.set(id, []);
    parts.get(id).push(line);
  };
  let open = null;
  lines.forEach((line, i) => {
    const o = OPEN.exec(line);
    const c = CLOSE.exec(line);
    if (o) {
      if (open) errors.push(`line ${i + 1}: part:${o[1]} opens inside part:${open}`);
      open = o[1];
      add(open, line);
      skeleton.push(`<part:${open}>`);
    } else if (c) {
      if (open !== c[1]) errors.push(`line ${i + 1}: /part:${c[1]} closes nothing`);
      else add(open, line);
      if (open === c[1]) open = null;
    } else if (open) {
      add(open, line);
    } else {
      const name = rowName(line);
      let owner = null;
      if (name) {
        for (const [key, id] of rows) {
          if (name === key || name.startsWith(`${key},`)) owner = id;
        }
      }
      if (owner) add(owner, line);
      else if (line.trim() !== '') skeleton.push(line);
    }
  });
  if (open) errors.push(`part:${open} is never closed`);
  return { parts, skeleton, errors };
}

const blockIds = (skeleton) =>
  new Set(skeleton.map((l) => /^<part:(.+)>$/.exec(l)?.[1]).filter(Boolean));

// The parts that differ between two versions of README.md or docs/index.html.
export function touchedInFile(oldText, newText) {
  const a = splitParts(oldText);
  const b = splitParts(newText);
  const touched = new Set();
  for (const id of new Set([...a.parts.keys(), ...b.parts.keys()])) {
    if ((a.parts.get(id) || []).join('\n') !== (b.parts.get(id) || []).join('\n')) touched.add(id);
  }
  // A new block may appear. An old block may not move, vanish or change its edges.
  const before = blockIds(a.skeleton);
  const kept = b.skeleton.filter((l) => {
    const id = /^<part:(.+)>$/.exec(l)?.[1];
    return !id || before.has(id);
  });
  if (a.skeleton.join('\n') !== kept.join('\n')) touched.add(COMMON);
  return touched;
}

// The part a file outside README.md and docs/index.html belongs to.
export function partOfPath(path, knownIds = new Set()) {
  const seg = path.split('/');
  if (seg.length === 1) return COMMON;
  if (seg[0] === 'docs') {
    const stem = seg.length === 3 && seg[1] === 'img' ? seg[2].replace(/\.[a-z0-9]+$/i, '') : '';
    return knownIds.has(stem) ? stem : COMMON;
  }
  return COMMON_DIRS.has(seg[0]) ? COMMON : seg[0];
}

// "Tajwid site: ..." names tajwid-site. "gym-tracker, telegram-hub: ..." names two parts.
export function titleParts(subject) {
  const m = /^([^:]+):\s+\S/.exec(subject);
  if (!m) return null;
  return m[1].split(',').map((s) => norm(s).replace(/ /g, '-'));
}

// A file of a closed project that is neither its README.md nor a screen.
export function strayInClosedFolder(path) {
  const seg = path.split('/');
  if (seg.length === 1 || COMMON_DIRS.has(seg[0]) || OPEN_DIRS.has(seg[0])) return false;
  return !/^[^/]+\/(README\.md|shots\/[^/]+\.webp)$/.test(path);
}

// An address that could belong to a real person.
export function realAddresses(text) {
  const found = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g) || [];
  return found.filter((a) => {
    const lower = a.toLowerCase();
    if (lower.includes('noreply') || lower === 'user@github.com') return false;
    return !/@(example\.(com|org|net)|sandbox\.local)$/.test(lower);
  });
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

function fileAt(cwd, rev, path) {
  try {
    return git(cwd, ['show', `${rev}:${path}`]);
  } catch {
    return '';
  }
}

// Checks every commit of the range. Returns the findings as lines of text.
export function check(cwd, range, only = null) {
  const findings = [];
  const shas = git(cwd, ['rev-list', '--reverse', '--no-merges', range]).split('\n').filter(Boolean);
  const report = [];
  const notes = [];

  for (const sha of shas) {
    const short = sha.slice(0, 7);
    const [subject, authorMail, committerMail] = git(cwd, ['show', '-s', '--format=%s%n%ae%n%ce', sha]).split('\n');
    let parent = EMPTY_TREE;
    try {
      parent = git(cwd, ['rev-parse', '--verify', '-q', `${sha}^`]).trim();
    } catch {
      // The first commit of a history has no parent.
    }

    const paths = git(cwd, ['diff', '--no-renames', '--name-only', parent, sha]).split('\n').filter(Boolean);
    const known = new Set();
    for (const file of SPLIT_FILES) {
      for (const rev of [parent, sha]) {
        for (const id of splitParts(fileAt(cwd, rev, file)).parts.keys()) known.add(id);
      }
    }
    const touched = new Set();
    for (const path of paths) {
      if (SPLIT_FILES.has(path)) {
        for (const id of touchedInFile(fileAt(cwd, parent, path), fileAt(cwd, sha, path))) touched.add(id);
      } else {
        touched.add(partOfPath(path, known));
      }
    }
    const list = [...touched].sort();
    report.push(`${short} ${subject}\n        changes: ${list.join(', ') || 'nothing'}`);

    const named = titleParts(subject);
    const reported = new Set();
    if (!named) {
      findings.push(`${short}: the title "${subject}" must start with the name of its part and a colon, for example "Moneyflowr: ..." or "Portfolio: ..."`);
    } else if (!named.includes(COMMON)) {
      const foreign = list.filter((id) => !named.includes(id));
      if (foreign.length) {
        findings.push(`${short}: the title names ${named.join(', ')}, but the commit also changes ${foreign.join(', ')}`);
        for (const id of foreign) reported.add(id);
      }
    }
    if (only && named && named.includes(COMMON)) {
      notes.push(`${short} is a Portfolio commit (changes: ${list.join(', ') || 'nothing'}). The common part needs Deni's yes.`);
    } else if (only) {
      const foreign = list.filter((id) => id !== only && !reported.has(id));
      if (foreign.length) findings.push(`${short}: outside ${only}, this commit changes ${foreign.join(', ')}`);
    }

    for (const mail of new Set([authorMail, committerMail])) {
      if (!/noreply/i.test(mail)) findings.push(`${short}: the commit carries the address ${mail}, not a noreply address`);
    }
    const added = git(cwd, ['show', '--format=', '--unified=0', '--no-renames', sha])
      .split('\n')
      .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
      .join('\n');
    for (const address of new Set(realAddresses(added))) {
      findings.push(`${short}: adds the address ${address}. Use an invented one, such as user@example.com`);
    }
  }

  // The state the range ends in.
  const tip = shas.length ? shas[shas.length - 1] : git(cwd, ['rev-parse', 'HEAD']).trim();
  for (const file of SPLIT_FILES) {
    for (const error of splitParts(fileAt(cwd, tip, file)).errors) findings.push(`${file}: ${error}`);
  }
  for (const path of git(cwd, ['ls-tree', '-r', '--name-only', tip]).split('\n').filter(Boolean)) {
    if (strayInClosedFolder(path)) {
      findings.push(`${path}: a closed project holds only README.md and shots/*.webp`);
    }
  }
  return { findings, report, notes };
}

function main(argv) {
  let only = null;
  let range = 'origin/main..HEAD';
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--as') {
      only = argv[i + 1];
      i += 1;
      if (!only) {
        console.error('--as needs the name of a part, for example --as tajwid-site');
        return 2;
      }
    } else if (argv[i].startsWith('-')) {
      console.error(`Unknown option ${argv[i]}. See the top of scripts/part-check.mjs.`);
      return 2;
    } else {
      range = argv[i];
    }
  }

  let result;
  try {
    result = check(process.cwd(), range, only);
  } catch (error) {
    console.error(`part-check could not read the range ${range}: ${String(error.stderr || error.message).trim()}`);
    console.error('In a shallow copy, fetch the history first: git fetch --unshallow origin');
    return 2;
  }
  if (!result.report.length) console.log(`No new commits in ${range}.`);
  for (const line of result.report) console.log(line);
  for (const line of result.notes) console.log(`note: ${line}`);
  if (result.findings.length) {
    console.error(`\npart-check: ${result.findings.length} finding(s). Do not push.`);
    for (const line of result.findings) console.error(`- ${line}`);
    return 1;
  }
  console.log('\npart-check: every commit stays inside the part its title names.');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
