#!/usr/bin/env node
// Fails when an evidence-plane IAM policy statement lets any AWS account assume
// a role: an Allow statement for sts:AssumeRole whose principal is "*", or a
// principal-ARN condition whose account segment is a wildcard.
//
// Usage: node scripts/check-evidence-plane-trust.mjs [root]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.argv[2] ?? join(import.meta.dirname, '..', 'infra', 'evidence-plane');

function terraformFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    if (entry === '.terraform') continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) files.push(...terraformFiles(path));
    else if (entry.endsWith('.tf')) files.push(path);
  }
  return files;
}

function stripComments(source) {
  return source
    .split('\n')
    .map((line) => {
      let inString = false;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '"' && line[i - 1] !== '\\') inString = !inString;
        if (inString) continue;
        if (ch === '#' || (ch === '/' && line[i + 1] === '/')) return line.slice(0, i);
      }
      return line;
    })
    .join('\n');
}

function statementBlocks(source) {
  const blocks = [];
  const opener = /\bstatement\s*\{/g;
  let match;
  while ((match = opener.exec(source)) !== null) {
    let depth = 1;
    let i = match.index + match[0].length;
    for (; i < source.length && depth > 0; i += 1) {
      if (source[i] === '{') depth += 1;
      else if (source[i] === '}') depth -= 1;
    }
    blocks.push({ offset: match.index, body: source.slice(match.index, i) });
  }
  return blocks;
}

const failures = [];
for (const file of terraformFiles(root)) {
  const source = stripComments(readFileSync(file, 'utf8'));
  for (const { offset, body } of statementBlocks(source)) {
    const line = source.slice(0, offset).split('\n').length;
    const where = `${relative(process.cwd(), file)}:${line}`;
    const isDeny = /\beffect\s*=\s*"Deny"/.test(body);
    const assumesRole = /"sts:AssumeRole"/.test(body);
    const wildcardPrincipal = /\bidentifiers\s*=\s*\[[^\]]*"\*"/.test(body);
    if (!isDeny && assumesRole && wildcardPrincipal) {
      failures.push(`${where}: sts:AssumeRole is allowed for principal "*"`);
    }
    if (!isDeny && /aws:PrincipalArn/.test(body) && /:iam::\*:/.test(body)) {
      failures.push(`${where}: aws:PrincipalArn condition matches any AWS account (iam::*:)`);
    }
  }
}

if (failures.length > 0) {
  console.error('Evidence-plane trust check failed:');
  for (const failure of failures) console.error(`  ${failure}`);
  console.error('Trust a specific account or exact role ARN instead of any AWS principal.');
  process.exit(1);
}
console.log('Evidence-plane trust check passed.');
