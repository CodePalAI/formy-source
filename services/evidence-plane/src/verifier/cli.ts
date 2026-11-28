#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { parseJson, parseTrustBundle } from '../core/index.js';
import { verifyPackage } from './verify.js';

async function main(): Promise<number> {
    const args = process.argv.slice(2);
    const bundles = [];
    let json = false;
    let env: 'production' | 'staging' | 'development' | 'test' | undefined;
    let pkg: string | undefined;
    for (let i = 0; i < args.length; i++) {
        const a = args[i]!;
        if (a === '--json') json = true;
        else if (a === '--bundle') {
            const f = args[++i];
            if (!f) throw new Error('--bundle needs file');
            bundles.push(parseTrustBundle(parseJson(await readFile(f))));
        } else if (a === '--environment') {
            env = args[++i] as typeof env;
        } else if (!pkg) pkg = a;
        else throw new Error(`unexpected ${a}`);
    }
    if (!pkg) {
        console.error(
            'usage: formy-verify <package.zip> [--json] [--bundle <file>]... [--environment production|staging|test]\nexit: 0 verified, 3 verified but not yet anchored, 1 failed or test material, 2 error',
        );
        return 2;
    }
    const res = await verifyPackage(await readFile(pkg), { bundles, expectEnvironment: env });
    if (json) console.log(JSON.stringify(res, null, 2));
    else {
        console.log(`תוצאה: ${res.verdict}\nVerdict: ${res.verdict}`);
        for (const c of res.checks)
            console.log(`${c.ok ? '✓' : '✗'} ${c.message_he}\n  ${c.message_en}`);
        if (res.verdict === 'test_material')
            console.log(
                'חומר בדיקה — לא ראיה בסביבת ייצור\nTest material — not production evidence',
            );
        if (res.verdict === 'verified_unanchored')
            console.log(
                'עדיין לא עוגן ברשימה יומית חתומה. הורידו את החבילה שוב אחרי הרשימה הבאה.\nNot yet anchored in a signed daily inventory. Download the package again after the next one.',
            );
    }
    // 3: intact, but not yet anchored in a daily root, so not a full pass.
    return res.verdict === 'verified' ? 0 : res.verdict === 'verified_unanchored' ? 3 : 1;
}
// Set the exit code instead of calling process.exit(): stdout to a pipe is
// asynchronous on macOS, and process.exit() drops whatever the kernel has not
// taken yet, which cut --json reports short at the pipe's buffer size.
main()
    .then((c) => {
        process.exitCode = c;
    })
    .catch((e) => {
        console.error(String(e));
        process.exitCode = 2;
    });
