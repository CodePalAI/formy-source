import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: false });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function packageFromInput(input) {
  const normalized = input.split(path.sep).join('/');
  const marker = '/node_modules/';
  const index = normalized.lastIndexOf(marker);
  const startsWithNodeModules = normalized.startsWith('node_modules/');
  if (index === -1 && !startsWithNodeModules) return undefined;
  const beforePackage = startsWithNodeModules ? 'node_modules/' : normalized.slice(0, index + marker.length);
  const rest = normalized.slice(startsWithNodeModules ? 'node_modules/'.length : index + marker.length).split('/');
  if (!rest[0]) return undefined;
  const name = rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
  const packageRoot = path.resolve(root, beforePackage, ...name.split('/'));
  return { name, packageRoot };
}

function licenseText(packageRoot) {
  const names = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE', 'NOTICE'];
  for (const name of names) {
    const file = path.join(packageRoot, name);
    if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  }
  return 'No license file found in the installed package.';
}

run(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit']);
mkdirSync(path.join(dist, 'src'), { recursive: true });

const result = await build({
  entryPoints: [path.join(root, 'src/index.ts')],
  outfile: path.join(dist, 'src/index.js'),
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  minify: true,
  keepNames: true,
  treeShaking: true,
  sourcemap: false,
  metafile: true,
});

const sourcePackage = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const distPackage = {
  name: sourcePackage.name,
  version: sourcePackage.version,
  description: sourcePackage.description,
  license: sourcePackage.license,
  homepage: 'https://formy.co.il/developers/automation',
  keywords: ['activepieces', 'formy', 'forms', 'surveys', 'signatures', 'automation'],
  type: 'commonjs',
  main: './src/index.js',
  dependencies: {},
  files: ['src/index.js', 'package.json', 'README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md'],
  // npm publishes a scoped package as restricted unless it says otherwise.
  publishConfig: { access: 'public' },
};
writeFileSync(path.join(dist, 'package.json'), `${JSON.stringify(distPackage, null, 2)}\n`);
// The published package has no repository to resolve relative links against,
// so the screenshot is left out and links to files in this directory become
// plain file names.
const readme = readFileSync(path.join(root, 'README.md'), 'utf8')
  .replace(/^!\[[^\]]*\]\((?!https?:)[^)]*\)\n\n?/gm, '')
  .replace(/\[([^\]]+)\]\((?!https?:|#)[^)]*\)/g, '$1');
writeFileSync(path.join(dist, 'README.md'), readme);
copyFileSync(path.join(root, 'LICENSE'), path.join(dist, 'LICENSE'));

const packages = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  const found = packageFromInput(input);
  if (!found || !existsSync(path.join(found.packageRoot, 'package.json'))) continue;
  const { name, packageRoot } = found;
  const pkg = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  const key = `${name}@${pkg.version ?? 'unknown'}`;
  if (packages.has(key)) continue;
  packages.set(key, {
    name,
    version: pkg.version ?? 'unknown',
    license: typeof pkg.license === 'string' ? pkg.license : 'unknown',
    text: licenseText(packageRoot),
  });
}

const notices = ['# Third-Party Notices', '', 'This bundle inlines the following third-party packages from npm.', ''];
for (const [key, info] of [...packages.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  notices.push(`## ${key}`, '', `License: ${info.license}`, '', '```', info.text, '```', '');
}
writeFileSync(path.join(dist, 'THIRD-PARTY-NOTICES.md'), notices.join('\n'));
