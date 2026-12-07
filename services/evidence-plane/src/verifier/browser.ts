import { unzipSync } from 'fflate';
import { parseTrustBundle } from '../core/index.js';
import { verifyPackage, type VerificationResult } from './verify.js';

const bundles =
    (globalThis as unknown as { FORMY_TRUST_BUNDLES?: unknown[] }).FORMY_TRUST_BUNDLES?.map((v) =>
        parseTrustBundle(v as never),
    ) ?? [];

type Lang = 'he' | 'en';

const TEXT = {
    verifying: { he: 'בודק…', en: 'Verifying…' },
    verdict: { he: 'תוצאה', en: 'Verdict' },
    verdicts: {
        verified: { he: 'התיעוד אומת', en: 'Evidence verified' },
        verified_unanchored: {
            he: 'התיעוד אומת, אבל עדיין לא עוגן ברשימה יומית',
            en: 'Evidence verified, but not yet anchored in a daily inventory',
        },
        failed: { he: 'האימות נכשל', en: 'Verification failed' },
        test_material: {
            he: 'חומר בדיקה, לא תיעוד אמיתי',
            en: 'Test material, not real evidence',
        },
    },
    certificate: {
        he: 'אישור השלמה: מסמך ש-Formy מפיקה, ולא תעודה של רשות מאשרת',
        en: 'Completion certificate: a record Formy generates, not a certificate issued by a certification authority.',
    },
    time: { he: 'הזמן לפי שעון השרתים של Formy', en: 'Time according to Formy servers.' },
    form: { he: 'טופס', en: 'Form' },
    completion: { he: 'מזהה השלמה', en: 'Completion ID' },
    recorded: { he: 'נרשם', en: 'Recorded' },
    objects: { he: 'קבצים', en: 'Objects' },
    save: { he: 'שמור', en: 'Save' },
    notProven: { he: 'מה האימות לא מוכיח', en: 'What verification does not prove' },
    notProvenBody: {
        he: 'האימות לא מוכיח זהות, סמכות משפטית, קריאה בפועל או חתימה מאושרת/מאובטחת.',
        en: 'Verification does not prove identity, legal authority, actual reading, or a certified/secure electronic signature.',
    },
    unanchored: {
        he: 'החבילה לא כוללת הוכחה שההשלמה נכללה ברשימה היומית החתומה של Formy, שמתפרסמת פעם ביום אחרי חצות UTC. זה קורה כשהחבילה הורדה לפני שהרשימה של אותו יום פורסמה. הורידו את החבילה שוב אחרי הרשימה הבאה. אם גם אז אין הוכחה, החבילה לא שלמה.',
        en: "The package has no proof that this completion is in Formy's signed daily inventory, which is published once a day after midnight UTC. That happens when the package was downloaded before that day's inventory was published. Download the package again after the next one. If the proof is still missing then, the package is incomplete.",
    },
    readError: { he: 'לא ניתן לקרוא את הקובץ', en: 'The file could not be read' },
} as const;

const $ = (id: string): HTMLElement => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`missing element #${id}`);
    return el;
};
const input = $('file') as HTMLInputElement;
const out = $('results');
let lang: Lang = 'he';
let lastPackage: Uint8Array | null = null;
let lastResult: VerificationResult | null = null;

function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text?: string,
    attrs: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
}

function ltr(text: string): HTMLSpanElement {
    return el('span', text, { dir: 'ltr' });
}

function saveObject(digest: string, mediaType: string): void {
    if (!lastPackage) return;
    const hex = digest.slice('sha-256:'.length);
    const files = unzipSync(lastPackage, { filter: (f) => f.name.startsWith(`objects/${hex}.`) });
    const entry = Object.entries(files)[0];
    if (!entry) return;
    const [path, bytes] = entry;
    const url = URL.createObjectURL(new Blob([bytes], { type: mediaType }));
    const link = el('a', undefined, { href: url, download: path.slice('objects/'.length) });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function render(res: VerificationResult): void {
    lastResult = res;
    const verdictText = TEXT.verdicts[res.verdict][lang];
    const heading = el('h2');
    heading.append(`${TEXT.verdict[lang]}: `, el('strong', verdictText));
    heading.className =
        res.verdict === 'verified' ? 'ok' : res.verdict === 'verified_unanchored' ? 'warn' : 'bad';

    const facts = el('dl');
    const fact = (label: string, value: string | undefined) => {
        if (!value) return;
        facts.append(el('dt', label));
        const dd = el('dd');
        dd.append(ltr(value));
        facts.append(dd);
    };
    fact(TEXT.form[lang], res.form?.title ?? res.form?.id);
    fact(TEXT.completion[lang], res.completion_id);
    fact(TEXT.recorded[lang], res.recorded_at);

    const checks = el('ul');
    for (const check of res.checks) {
        const item = el(
            'li',
            `${check.ok ? '✓' : '✗'} ${lang === 'he' ? check.message_he : check.message_en}`,
        );
        item.className = check.ok ? 'ok' : 'bad';
        checks.append(item);
    }

    const objects = el('ul');
    for (const obj of res.objects) {
        const item = el('li');
        item.append(`${obj.role} `, ltr(obj.digest), ' ');
        const button = el('button', TEXT.save[lang], { type: 'button' });
        button.addEventListener('click', () => saveObject(obj.digest, obj.media_type));
        item.append(button);
        objects.append(item);
    }

    const details = el('details');
    details.append(el('summary', TEXT.notProven[lang]), el('p', TEXT.notProvenBody[lang]));

    const unanchored =
        res.verdict === 'verified_unanchored'
            ? [el('p', TEXT.unanchored[lang], { class: 'warn', role: 'status' })]
            : [];
    out.replaceChildren(
        heading,
        ...unanchored,
        facts,
        el('p', TEXT.certificate[lang]),
        el('p', TEXT.time[lang]),
        checks,
        el('h3', TEXT.objects[lang]),
        objects,
        details,
    );
}

async function handle(file: File): Promise<void> {
    out.textContent = TEXT.verifying[lang];
    try {
        lastPackage = new Uint8Array(await file.arrayBuffer());
        render(await verifyPackage(lastPackage, { bundles, expectEnvironment: 'production' }));
    } catch {
        lastPackage = null;
        lastResult = null;
        out.textContent = TEXT.readError[lang];
    }
}

input.addEventListener('change', () => {
    const f = input.files?.[0];
    if (f) void handle(f);
});
$('drop').addEventListener('dragover', (e) => {
    e.preventDefault();
});
$('drop').addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files[0];
    if (f) void handle(f);
});
$('lang').addEventListener('click', () => {
    lang = lang === 'he' ? 'en' : 'he';
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
    if (lastResult) render(lastResult);
});
