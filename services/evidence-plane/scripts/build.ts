import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { zipSync, strToU8 } from 'fflate';
import { createHash } from 'node:crypto';
import { parseCanonical } from '../src/core/json.js';

const root = new URL('..', import.meta.url);
const f = (p: string) => new URL(p, root).pathname;
// esbuild turns require() calls inside bundled CommonJS packages (the AWS SDK)
// into a shim that throws "Dynamic require of ... is not supported" in ESM
// output unless a real require is in scope.
const esmRequire = {
    js: "import { createRequire as __formyCreateRequire } from 'node:module'; const require = __formyCreateRequire(import.meta.url);",
};
await rm(f('dist'), { recursive: true, force: true });
await mkdir(f('dist/lambda'), { recursive: true });
const lambdaBundles: string[] = [];
for (const fn of ['capture', 'control', 'inventory', 'sweeper']) {
    const entry = f(`src/lambda/${fn}.ts`);
    if (!existsSync(entry)) {
        console.log(`skip ${fn}: src/lambda/${fn}.ts not found`);
        continue;
    }
    const out = f(`dist/lambda/${fn}/index.mjs`);
    await build({
        entryPoints: [entry],
        outfile: out,
        bundle: true,
        platform: 'node',
        target: 'node24',
        format: 'esm',
        packages: 'bundle',
        banner: esmRequire,
    });
    lambdaBundles.push(pathToFileURL(out).href);
    const js = await readFile(out);
    const zipped = zipSync(
        { 'index.mjs': js },
        // Zip stores local time. A local-time date gives the same bytes in every
        // time zone, so a build on a Mac matches the deploy workflow's.
        { mtime: new Date(1980, 0, 1), level: 9 },
    );
    await writeFile(f(`dist/${fn}.zip`), zipped);
}
// Load every Lambda bundle and serve one request through the in-memory
// adapters (no AWS environment is passed), so a bundling fault fails the build
// instead of every invocation. The first bundle is capture.
const smoke = `
for (const url of process.argv.slice(1)) {
    const { handler } = await import(url);
    if (typeof handler !== 'function') throw new Error(url + ' has no handler export');
}
const { handler } = await import(process.argv[1]);
const res = await handler(
    { httpMethod: 'GET', path: '/status', headers: {}, requestContext: { identity: { userArn: 'arn:aws:sts::123456789012:assumed-role/formy-evidence-app-capture/build' } } },
    { invokedFunctionArn: 'arn:aws:lambda:il-central-1:123456789012:function:build' },
);
if (res.statusCode !== 200) throw new Error('capture GET /status returned ' + res.statusCode + ': ' + res.body);
`;
if (lambdaBundles.length > 0) {
    execFileSync(process.execPath, ['--input-type=module', '-e', smoke, ...lambdaBundles], {
        env: { PATH: process.env.PATH ?? '' },
        stdio: 'inherit',
    });
    console.log(
        `smoke: ${lambdaBundles.length} Lambda bundles load; capture GET /status returned 200`,
    );
}
await mkdir(f('dist/verifier'), { recursive: true });
await build({
    entryPoints: [f('src/verifier/cli.ts')],
    outfile: f('dist/verifier/formy-verify.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    packages: 'bundle',
    banner: esmRequire,
});
const embedTest = process.env.FORMY_EMBED_TEST_TRUST === '1';
let trust = '[]';
if (embedTest && existsSync(f('trust/test.json')))
    trust = JSON.stringify([parseCanonical(await readFile(f('trust/test.json')))]);
else if (!existsSync(f('trust/production.json')))
    console.log('no production keys pinned in this build');
const browserBundle = f('dist/verifier/browser.js');
await build({
    entryPoints: [f('src/verifier/browser.ts')],
    outfile: browserBundle,
    bundle: true,
    platform: 'browser',
    target: 'es2023',
    format: 'iife',
    define: { FORMY_TRUST_BUNDLES: trust },
    minify: true,
});
const js = await readFile(browserBundle, 'utf8');
const css = `:root{color-scheme:light;--ink:#241c15;--muted:#665b50;--paper:#f4efe4;--rule:#b9aa95;--accent:#6b2d16}*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 15% 0,#fff8e8,transparent 30rem),var(--paper);color:var(--ink);font-family:"Noto Sans Hebrew","Arial Hebrew",Arial,sans-serif;line-height:1.6}main{max-width:980px;margin:auto;padding:48px 24px}h1{font-family:"Noto Serif Hebrew","Times New Roman",David,serif;font-size:clamp(2.4rem,8vw,5.8rem);line-height:.95;margin:0 0 24px;border-block-end:2px solid var(--ink);padding-block-end:20px}.lede{font-size:1.25rem;color:var(--muted);max-width:60ch}.drop{border:1px solid var(--rule);padding:36px;background:rgba(255,255,255,.38);box-shadow:0 18px 60px rgba(36,28,21,.08);margin:32px 0}.drop:focus-within,button:focus-visible,input:focus-visible{outline:3px solid var(--accent);outline-offset:4px}button{background:var(--ink);color:var(--paper);border:0;padding:.7rem 1rem}li{margin:.55rem 0}.ok{color:#1f5c35}.warn{color:#7a4a00}.bad{color:#9a2a18}@media (prefers-reduced-motion:no-preference){.drop{transition:transform .2s}.drop:hover{transform:translateY(-2px)}}`;
const h = (s: string) => createHash('sha256').update(s).digest('base64');
const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${h(js)}'; style-src 'sha256-${h(css)}'; img-src data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'"><title>Formy evidence verifier</title><style>${css}</style></head><body><main><button id="lang" type="button">English / עברית</button><h1>בודק ראיות Formy</h1><p class="lede">בדיקה מקומית ושקטה של חבילת ראיות. אין חיבור לרשת, והקבצים אינם מוצגים בדפדפן.</p><section id="drop" class="drop" tabindex="0" aria-live="polite"><label><strong>גררו ZIP לכאן או בחרו קובץ</strong><br><input id="file" type="file" accept=".zip,application/zip"></label></section><section id="results" aria-live="polite"></section></main><script>${js}</script></body></html>`;
if (/https?:\/\//u.test(html)) throw new Error('offline page contains fetchable URL');
await writeFile(f('dist/verifier/index.html'), html);
await rm(browserBundle);
