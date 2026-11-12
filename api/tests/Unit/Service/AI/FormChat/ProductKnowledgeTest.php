<?php

use App\Service\AI\FormChat\ProductAvailability;
use App\Service\AI\FormChat\ProductKnowledge;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;

/*
 * The product knowledge the form assistant is given per turn.
 *
 * The prompt tells the assistant to answer product questions from its list
 * and only its list, so a capability that is not selected for a question is a
 * capability the owner is told does not exist. These pin the selection on the
 * questions owners ask, in the words they ask them, and pin the other half of
 * the rule: a capability their plan or installation does not have is
 * described as exactly that.
 */

beforeEach(function () {
    ProductKnowledge::flush();
});

function knowledgeEntry(string $id): array
{
    $entries = ProductKnowledge::entries();
    expect($entries)->toHaveKey($id);

    return $entries[$id];
}

/** Every plan feature and deployment switch on, except the ones named. */
function knowledgeParams(array $withoutFeatures = [], array $offSwitches = [], array $limits = []): array
{
    $features = [];
    foreach (GeneratedFormCapabilities::featureKeys() as $feature) {
        $features[$feature] = ! in_array($feature, $withoutFeatures, true);
    }
    $availability = array_fill_keys(ProductAvailability::SWITCHES, true);
    foreach ($offSwitches as $switch) {
        $availability[$switch] = false;
    }

    return [
        GeneratedFormCapabilities::PARAM_KEY => $features,
        ProductAvailability::PARAM_KEY => $availability,
        ProductKnowledge::PARAM_LIMITS => $limits,
    ];
}

it('finds the capability an owner asks about, in the words owners use', function (string $question, string $expected) {
    expect(ProductKnowledge::select($question))->toContain($expected);
})->with([
    ['אחרי שהלקוח חותם אני רוצה לחתום גם', 'signing-flow'],
    ['איך אני שולח עותק למשרד אחרי שהלקוח חותם?', 'signing-flow'],
    ['אפשר לשלוח תזכורת למי שלא חתם?', 'signing-reminders-and-returns'],
    ['איך מוודאים שמי שחותם הוא באמת הלקוח? קוד למייל?', 'signing-otp'],
    ['מה זה תעודת ההשלמה שמצורפת ל-PDF?', 'signing-certificate-and-evidence'],
    ['איך בודקים שמסמך חתום לא שונה?', 'signature-verification'],
    ['אפשר להעלות PDF קיים ולהחתים עליו?', 'document-signing-pdf'],
    ['יש לי הצעת מחיר ואני רוצה שהלקוח יאשר אותה בחתימה', 'quote-acceptance'],
    ['איך אני שולח לדנה את החוזה לחתימה?', 'send-for-signature'],
    ['איך נספרים המסמכים החתומים במסלול? כל חותם נספר?', 'signed-documents-meter'],
    ['איפה הקישור לטופס?', 'share-link'],
    ['איך מטמיעים את הטופס באתר שלי?', 'embed-form'],
    ['אפשר לחבר דומיין משלי?', 'custom-domain'],
    ['איך מייצאים את התגובות לאקסל?', 'responses-export'],
    ['כמה אנשים צפו בטופס ולא מילאו?', 'form-analytics'],
    ['אפשר לקבל SMS על כל תגובה חדשה?', 'sms-notifications'],
    ['אפשר לחבר לסלאק?', 'slack-discord-telegram'],
    ['אפשר שהקבצים יישמרו בגוגל דרייב בתיקייה לפי שם הלקוח?', 'google-drive'],
    ['אפשר לחבר למאנדיי?', 'monday-via-make'],
    ['אפשר להפיק חשבונית בחשבונית ירוקה אוטומטית?', 'morning-invoices'],
    ['איך סוגרים את הטופס בתאריך מסוים?', 'close-form'],
    ['שהטופס ייסגר אחרי 50 נרשמים', 'close-form'],
    ['איך שמים סיסמה על הטופס?', 'form-password'],
    ['מחקתי טופס בטעות, אפשר לשחזר?', 'delete-restore-form'],
    ['איך מזמינים עובד לסביבת העבודה?', 'team-members'],
    ['אפשר לחבר את Claude או ChatGPT לפורמי?', 'connect-ai-assistants'],
    ['איפה נשמר המידע של הטופס? זה מוצפן?', 'data-storage-and-access'],
    ['איך מוסיפים פיקסל של פייסבוק?', 'tracking-consent'],
    ['איך ממשיכים מספור מפנקס קבלות קיים?', 'running-numbers'],
    ['אפשר שהמספר יתחיל מ-1044?', 'running-numbers'],
    ['איך רואים כמה כסף נכנס לפי דירה?', 'summary-totals'],
    ['יש סכום לעמודה בסיכום?', 'summary-totals'],
    ['צריך חתימה וחותמת של החברה באותו שדה', 'signature-stamp'],
    ['איך החותם מעלה את החותמת שלו?', 'signature-stamp'],
    ['how do I add a company stamp?', 'signature-stamp'],
]);

it('selects nothing for a message that is not about another capability', function (string $message) {
    expect(ProductKnowledge::select($message))->toBe([]);
})->with([
    'תשנה את הצבע של הטופס לכחול',
    'מה אתה יכול לעשות לי בטופס הזה?',
    'תכתוב לי בבקשה פוסט לפייסבוק על העסק שלי',
    'הגבילו את מספר ימי החופש למספר בין 0 ל-31',
]);

it('keeps the company stamp out of questions about signing, the company or the business', function (string $message) {
    // "חותמת" without its ת is "חותם", the person signing, and the stamp's
    // phrasings stay off words like "החברה" and "העסק".
    expect(ProductKnowledge::select($message))->not->toContain('signature-stamp');
})->with([
    'איך מוסיפים חתימה דיגיטלית',
    'תוסיף חתימה בסוף הטופס',
    'שהלקוח יחתום על ההסכם',
    'תוסיף שדה לשם החברה',
    'תוסיף לוגו של העסק לטופס',
]);

it('leaves a question the prompt already answers to the prompt', function () {
    // Per-client prefill is answered by the prompt's own core list, and the
    // link is built by the executor. The manifest's prefill entries absorb
    // the question so no unrelated entry is dragged in on shared words.
    expect(ProductKnowledge::select('שאלה, יש לי טופס של קליטת לקוחות ויש שדות שאני צריך לשנות לפני שליחה לכל לקוח. איך עושים את זה?'))
        ->toBe([])
        ->and(ProductKnowledge::select('תכין לי קישור לדנה כהן עם חבילה 2 ומחיר 13,000'))
        ->toBe([]);
});

it('keeps a follow-up on the subject of the message before it', function () {
    $history = [
        ['role' => 'user', 'content' => 'איך מגדירים סבב חתימות שבו המנהל מאשר אחרי העובד?'],
        ['role' => 'assistant', 'content' => 'בהגדרות, בלשונית שליחה ותגובות...'],
    ];

    expect(ProductKnowledge::select('ואפשר להוסיף גם עותק למשרד?', $history))->toContain('signing-flow');
});

it('gives the whole entry to an owner who has the capability', function () {
    $text = ProductKnowledge::resolve(knowledgeEntry('slack-discord-telegram'), knowledgeParams());

    expect($text)->toBe(trim(preg_replace('/\s+/u', ' ', knowledgeEntry('slack-discord-telegram')['knowledge']) . ' '
        . preg_replace('/\s+/u', ' ', knowledgeEntry('slack-discord-telegram')['extras'][0]['open'])));
});

it('tells an owner without the plan feature that it is not on their plan, and nothing else', function () {
    $entry = knowledgeEntry('slack-discord-telegram');
    $text = ProductKnowledge::resolve($entry, knowledgeParams(withoutFeatures: ['pro_integrations']));

    expect($text)->toBe(trim(preg_replace('/\s+/u', ' ', $entry['gates'][0]['closed'])))
        ->and($text)->toContain('Basic')
        ->and($text)->not->toContain(trim(mb_substr($entry['knowledge'], 0, 60)));
});

it('closes running numbers on plans without generated ids', function () {
    $entry = knowledgeEntry('running-numbers');
    $text = ProductKnowledge::resolve($entry, knowledgeParams(withoutFeatures: ['generated_ids']));

    expect($text)->toBe(trim(preg_replace('/\s+/u', ' ', $entry['gates'][0]['closed'])))
        ->and($text)->toContain('מספר רץ אוטומטי')
        ->and($text)->not->toContain(trim(mb_substr($entry['knowledge'], 0, 60)));
});

it('never describes a phone channel a workspace cannot deliver on', function () {
    $entry = knowledgeEntry('sms-notifications');

    // Plan has it, installation does not: the deployment gate answers.
    $offline = ProductKnowledge::resolve($entry, knowledgeParams(offSwitches: ['sms']));
    expect($offline)->toBe(trim(preg_replace('/\s+/u', ' ', collect($entry['gates'])->firstWhere('deployment', 'sms')['closed'])));

    // No plan context at all is still no deployment fact: closed.
    $unknown = ProductKnowledge::resolve($entry, []);
    expect($unknown)->toBe($offline);
});

it('reads a plan limit of zero as unavailable and an unlimited one as available', function () {
    $entry = knowledgeEntry('custom-domain');
    $closed = trim(preg_replace('/\s+/u', ' ', collect($entry['gates'])->firstWhere('limit', 'custom_domains')['closed']));

    expect(ProductKnowledge::resolve($entry, knowledgeParams(limits: ['custom_domains' => 0])))->toBe($closed)
        ->and(ProductKnowledge::resolve($entry, knowledgeParams(limits: ['custom_domains' => null])))->not->toBe($closed)
        ->and(ProductKnowledge::resolve($entry, knowledgeParams(limits: ['custom_domains' => 1])))->not->toBe($closed);
});

it('renders the chosen entries in full and every other one by name, marked when unavailable', function () {
    $params = knowledgeParams(withoutFeatures: ['pro_integrations'], offSwitches: ['morning']);
    $rendered = ProductKnowledge::render('איך סוגרים את הטופס בתאריך מסוים?', [], $params);

    expect($rendered)->toContain('[close-form] ' . trim(preg_replace('/\s+/u', ' ', knowledgeEntry('close-form')['knowledge'])))
        ->and($rendered)->toContain("slack-discord-telegram (not on this owner's plan)")
        ->and($rendered)->toContain('morning-invoices (not available on this installation)')
        ->and($rendered)->not->toContain('signing-flow (not');

    // Every entry appears exactly once: in full, or by name in the index.
    $index = implode("\n", array_filter(
        explode("\n", $rendered),
        // Areas may be hyphenated (form-editor).
        static fn (string $line): bool => preg_match('/^  - [a-z][a-z-]*: /', $line) === 1,
    ));
    foreach (array_keys(ProductKnowledge::entries()) as $id) {
        $inFull = substr_count($rendered, "[{$id}]");
        $byName = preg_match_all('/(?<![a-z-])' . preg_quote($id, '/') . '(?![a-z-])/', $index);
        expect($inFull + $byName)->toBe(1, $id);
    }
});

it('keeps the per-turn knowledge small', function () {
    // The point of retrieval: breadth without paying for all of it on every
    // turn. Three full entries and a line for each of the rest.
    $rendered = ProductKnowledge::render('אחרי שהלקוח חותם אני רוצה לחתום גם, ושיישלח עותק למשרד', [], knowledgeParams());
    $everything = implode(' ', ProductKnowledge::allTexts());

    expect(mb_strlen($rendered))->toBeLessThan(8_000)
        ->and(mb_strlen($rendered))->toBeLessThan(mb_strlen($everything) / 5)
        ->and(mb_strlen(ProductKnowledge::render('תשנה את הצבע לכחול', [], knowledgeParams())))->toBeLessThan(2_500);
});

it('resolves every feature, limit and switch the manifest gates on', function () {
    expect(array_diff(ProductKnowledge::features(), GeneratedFormCapabilities::featureKeys()))->toBe([])
        ->and(array_diff(ProductKnowledge::deployments(), ProductAvailability::SWITCHES))->toBe([]);

    $plans = file_get_contents(dirname(__DIR__, 5) . '/config/plans.php');
    foreach (ProductKnowledge::limits() as $limit) {
        expect($plans)->toContain("'{$limit}' =>");
    }
});

it('names the same deployment switches the manifest build accepts', function () {
    $source = file_get_contents(dirname(__DIR__, 6) . '/client/data/capabilities.js');
    preg_match('/export const DEPLOYMENT_SWITCHES = \[([\s\S]*?)\]/', $source, $match);
    preg_match_all("/'([a-z_]+)'/", $match[1] ?? '', $switches);

    expect($switches[1])->toEqualCanonicalizing(ProductAvailability::SWITCHES);
});

it('never puts a placeholder, an address or a hand-typed label in what the model reads', function () {
    foreach (ProductKnowledge::allTexts() as $text) {
        expect($text)->not->toMatch('/[{}]/')
            ->and($text)->not->toMatch('#https?://|www\.|formy\.co\.il#i');
    }
});

it('names the plans the way the plan badge does', function () {
    $badges = json_decode(file_get_contents(__DIR__ . '/../../../../../../client/i18n/lang/he.json'), true, flags: JSON_THROW_ON_ERROR)['dashboard']['workspace']['plan_badge'];

    foreach ($badges as $name) {
        expect(ProductKnowledge::PLAN_NAMES)->toContain($name . ' (');
    }
});
