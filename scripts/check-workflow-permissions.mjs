#!/usr/bin/env node
// Guards what a GitHub Actions job can reach (FORMY-SEC-3). The AWS deploy role
// trusts any job on main that can mint an OIDC token, and CI jobs run npm and
// composer install scripts, so a token in the wrong job is a takeover of the
// AWS account. Fails when:
// - a workflow has no top-level `permissions`, or grants `id-token` there;
// - a job that calls aws-actions/configure-aws-credentials lacks
//   `id-token: write`, or a job that does not call it can request `id-token`;
// - a job calls a local reusable workflow whose permissions exceed the ones the
//   call grants (GitHub refuses that run outright, at deploy time);
// - an action is not pinned to a full commit SHA with a `# <version>` comment.
//
// Usage: node scripts/check-workflow-permissions.mjs [repository root]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.argv[2] ?? join(import.meta.dirname, '..');
const AWS_ACTION = 'aws-actions/configure-aws-credentials';
const SCOPES = [
  'actions', 'artifact-metadata', 'attestations', 'checks', 'contents', 'deployments', 'discussions',
  'id-token', 'issues', 'models', 'packages', 'pages', 'pull-requests', 'security-events', 'statuses',
];
const LEVEL = { none: 0, read: 1, write: 2 };

const failures = [];
const fail = (file, message) => failures.push(`${relative(root, file)}: ${message}`);

function listFiles(dir, match) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(path, match));
    else if (match(entry.name)) files.push(path);
  }
  return files.sort();
}

const indentOf = (line) => line.match(/^ */)[0].length;
const stripComment = (value) => value.replace(/\s+#.*$/, '').trim();

// The workflow as lines with block-scalar bodies (`run: |`, `script: |`)
// blanked, so a `uses:` or `permissions:` written inside a script is not read
// as YAML.
function yamlLines(source) {
  const lines = source.split('\n');
  let scalarIndent = -1;
  return lines.map((line) => {
    if (scalarIndent >= 0) {
      if (line.trim() === '' || indentOf(line) > scalarIndent) return '';
      scalarIndent = -1;
    }
    if (/^\s*(-\s+)?[\w-]+:\s*[|>][+-]?\d*\s*(#.*)?$/.test(line)) scalarIndent = indentOf(line.replace(/-\s+/, (m) => ' '.repeat(m.length)));
    return line;
  });
}

// Reads the `permissions:` key at `indent` among lines[start..end) as a map
// scope -> level, or null when the key is absent.
function readPermissions(lines, start, end, indent) {
  const prefix = `${' '.repeat(indent)}permissions:`;
  for (let i = start; i < end; i += 1) {
    if (!lines[i].startsWith(prefix) || indentOf(lines[i]) !== indent) continue;
    const inline = stripComment(lines[i].slice(prefix.length));
    if (inline === 'read-all' || inline === 'write-all') {
      const level = inline === 'read-all' ? 'read' : 'write';
      return Object.fromEntries(SCOPES.map((scope) => [scope, scope === 'id-token' && level === 'read' ? 'none' : level]));
    }
    if (inline.startsWith('{')) {
      const body = inline.replace(/^\{|\}$/g, '').trim();
      return Object.fromEntries(body ? body.split(',').map((pair) => pair.split(':').map((part) => part.trim())) : []);
    }
    if (inline !== '') throw new Error(`unreadable permissions value "${inline}"`);
    const map = {};
    for (let j = i + 1; j < end; j += 1) {
      if (lines[j].trim() === '' || lines[j].trim().startsWith('#')) continue;
      if (indentOf(lines[j]) <= indent) break;
      const entry = lines[j].trim().match(/^([\w-]+):\s*(.*)$/);
      if (!entry) throw new Error(`unreadable permissions entry "${lines[j].trim()}"`);
      map[entry[1]] = stripComment(entry[2]);
    }
    return map;
  }
  return null;
}

const grants = (permissions, scope) => LEVEL[permissions?.[scope] ?? 'none'] ?? 0;

// `jobs:` children: name, line span, and whether the job is a reusable call.
function jobsOf(lines) {
  const at = lines.indexOf('jobs:');
  if (at < 0) return [];
  const starts = [];
  for (let i = at + 1; i < lines.length; i += 1) {
    if (/^\S/.test(lines[i]) && !lines[i].startsWith('#')) break;
    const match = lines[i].match(/^ {2}([\w-]+):\s*$/);
    if (match) starts.push({ name: match[1], start: i });
  }
  const end = (() => {
    for (let i = at + 1; i < lines.length; i += 1) if (/^\S/.test(lines[i]) && !lines[i].startsWith('#')) return i;
    return lines.length;
  })();
  return starts.map((job, k) => ({ ...job, end: k + 1 < starts.length ? starts[k + 1].start : end }));
}

const usesIn = (lines, start, end) => {
  const found = [];
  for (let i = start; i < end; i += 1) {
    const match = lines[i].match(/^\s*(?:-\s+)?uses:\s*(.*)$/);
    if (match) found.push({ line: i + 1, raw: match[1], indent: indentOf(lines[i]) });
  }
  return found;
};

function checkPin(file, use) {
  const raw = use.raw.trim();
  const target = raw.replace(/\s+#.*$/, '').replace(/^["']|["']$/g, '');
  if (target.startsWith('./') || target.startsWith('docker://')) return;
  if (!/^[\w.-]+\/[\w.-]+(\/[\w./-]+)?@[0-9a-f]{40}$/.test(target)) {
    fail(file, `line ${use.line}: ${target} is not pinned to a full commit SHA`);
  } else if (!/\s#\s*v?\d[\w.-]*\s*$/.test(raw)) {
    fail(file, `line ${use.line}: ${target} needs a "# <version>" comment naming the release it pins`);
  }
}

const workflows = listFiles(join(root, '.github', 'workflows'), (name) => /\.ya?ml$/.test(name));
const actions = listFiles(join(root, '.github', 'actions'), (name) => /^action\.ya?ml$/.test(name));
const parsed = new Map(workflows.map((file) => [file, yamlLines(readFileSync(file, 'utf8'))]));
let jobCount = 0;
let pinCount = 0;

for (const file of actions) {
  const lines = yamlLines(readFileSync(file, 'utf8'));
  for (const use of usesIn(lines, 0, lines.length)) {
    checkPin(file, use);
    pinCount += 1;
  }
}

for (const [file, lines] of parsed) {
  let top;
  try {
    top = readPermissions(lines, 0, lines.indexOf('jobs:') < 0 ? lines.length : lines.indexOf('jobs:'), 0);
  } catch (error) {
    fail(file, error.message);
    continue;
  }
  if (top === null) fail(file, 'no top-level permissions: declare `permissions: contents: read` (or less)');
  else if (grants(top, 'id-token') > 0) fail(file, 'grants id-token at the top level: grant it only on the jobs that call configure-aws-credentials');

  for (const job of jobsOf(lines)) {
    jobCount += 1;
    let own;
    try {
      own = readPermissions(lines, job.start + 1, job.end, 4);
    } catch (error) {
      fail(file, `job ${job.name}: ${error.message}`);
      continue;
    }
    const effective = own ?? top ?? {};
    const uses = usesIn(lines, job.start + 1, job.end);
    const call = uses.find((use) => use.indent === 4);
    const steps = uses.filter((use) => use !== call);
    steps.forEach((use) => checkPin(file, use));
    pinCount += steps.length;
    const assumesAws = steps.some((use) => use.raw.trim().startsWith(`${AWS_ACTION}@`));

    if (assumesAws && effective['id-token'] !== 'write') {
      fail(file, `job ${job.name} calls configure-aws-credentials without its own "id-token: write"`);
    }
    if (!assumesAws && grants(effective, 'id-token') > 0) {
      fail(file, `job ${job.name} can request id-token but never calls configure-aws-credentials`);
    }
    if (assumesAws && own === null) {
      fail(file, `job ${job.name} calls configure-aws-credentials: declare its permissions on the job`);
    }

    if (!call) continue;
    const target = stripComment(call.raw).replace(/^["']|["']$/g, '');
    if (!target.startsWith('./')) {
      checkPin(file, call);
      pinCount += 1;
      continue;
    }
    const calledFile = join(root, target);
    const called = parsed.get(calledFile);
    if (!called) {
      fail(file, `job ${job.name} calls ${target}, which is not a workflow here`);
      continue;
    }
    const asks = [readPermissions(called, 0, called.indexOf('jobs:'), 0)];
    for (const calledJob of jobsOf(called)) asks.push(readPermissions(called, calledJob.start + 1, calledJob.end, 4));
    for (const ask of asks.filter(Boolean)) {
      for (const [scope, level] of Object.entries(ask)) {
        if ((LEVEL[level] ?? 0) > grants(effective, scope)) {
          fail(file, `job ${job.name} grants ${scope}: ${effective[scope] ?? 'none'}, but ${target} asks for ${scope}: ${level}`);
        }
      }
    }
  }
}

if (failures.length > 0) {
  console.error('check-workflow-permissions: FAIL');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`check-workflow-permissions: OK — ${workflows.length} workflows, ${jobCount} jobs, ${pinCount} pinned action references.`);
