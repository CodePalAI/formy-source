<?php

use App\Models\Studio\StudioRun;
use App\Service\Studio\StudioEquivalents;
use Illuminate\Support\Facades\Cache;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/**
 * "החליפו "סניף" ב"מרכז שירות"" where the forms print the word in bank
 * details too ("שם הסניף", "מספר הסניף"): asked by code whether those are
 * meant, the same way every time, each answer with the forms it changes; the
 * answer chosen builds the change by code (B-F06; the golden C11).
 */
const BANK_TEXTS = [
    'a.pdf' => "יש לפנות לסניף הקרוב.\nפרטי חשבון: שם הסניף: ____ מספר הסניף: ____",
    'b.pdf' => 'פרטי חשבון הבנק: שם הבנק ____ שם הסניף ____ מספר חשבון ____',
    'c.pdf' => 'את הטופס יש להגיש בסניף.',
    'd.pdf' => 'טופס בקשה בלי שום פרט נוסף.',
    'e.pdf' => "יש להגיש את הטופס בסניף.\nيجب تقديم النموذج في الفرع.\nاسم الفرع: ____ رقم الحساب: ____",
];

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    $this->texts = BANK_TEXTS;
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect([
        'text' => $this->texts[(string) $request['filename']],
        'text_excerpt' => $this->texts[(string) $request['filename']],
    ])]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $this->ids = [];
    $pages = 0;
    foreach (array_keys(BANK_TEXTS) as $name) {
        $this->ids[$name] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    }

    $this->understood = [];
    $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => array_shift($this->understood) ?? throw new RuntimeException('no scripted answer'));
    $this->ask = function (string $message): array {
        $id = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => $message])->assertStatus(202)->json('turn.id');

        return $this->getJson(route('studio.chat.turns.show', [$this->workspace, $id]))->assertOk()->json('turn');
    };
    $this->names = fn (array $ids) => collect($ids)->map(fn (string $id) => array_search($id, $this->ids, true))->sort()->values()->all();
});

it('asks whether the bank details are meant too, by code, the same every time, each answer with the forms it changes', function () {
    $first = ($this->ask)('החליפו "סניף" ב"מרכז שירות"')['result'];
    $again = ($this->ask)('החליפו "סניף" ב"מרכז שירות"')['result'];

    expect($first['kind'])->toBe('clarify')
        ->and($this->calls)->toHaveCount(0)
        ->and($first['question_he'])->toBe('המילה "סניף" מופיעה בטפסים גם בפרטי חשבון הבנק, כמו "שם הסניף" ו"מספר הסניף". להחליף אותה גם שם?')
        ->and(array_column($first['options'], 'label_he'))->toBe(['רק מחוץ לפרטי הבנק (3 טפסים)', 'בכל מקום, גם בפרטי הבנק (4 טפסים)'])
        ->and(($this->names)($first['options'][0]['document_ids']))->toBe(['a.pdf', 'c.pdf', 'e.pdf'])
        ->and(($this->names)($first['options'][1]['document_ids']))->toBe(['a.pdf', 'b.pdf', 'c.pdf', 'e.pdf'])
        ->and(array_column($first['options'], 'patch'))->toBe([
            ['message' => 'החליפו "סניף" ב"מרכז שירות" — בלי פרטי הבנק'],
            ['message' => 'החליפו "סניף" ב"מרכז שירות" — גם בפרטי הבנק'],
        ])
        ->and([$again['question_he'], $again['options']])->toBe([$first['question_he'], $first['options']]);
});

it('builds the change an answer chose by code: outside the bank details, its labels kept, in Arabic too; or everywhere', function () {
    // The workspace knows the word's Arabic, and the new text's.
    Cache::put(StudioEquivalents::rememberedKey($this->workspace->id, 'סניף', 'find'), [['language' => 'ar', 'phrase' => 'الفرع']], now()->addDay());
    Cache::put(StudioEquivalents::rememberedKey($this->workspace->id, 'מרכז שירות', 'new_text'), [['language' => 'ar', 'phrase' => 'مركز الخدمة']], now()->addDay());

    $outside = ($this->ask)('החליפו "סניף" ב"מרכז שירות" — בלי פרטי הבנק');
    $run = StudioRun::findOrFail($outside['result']['run']['id']);
    $rule = collect($run->plan['rules'])->firstWhere('type', 'replace_text');
    $arabic = collect($run->plan['rules'])->firstWhere('language', 'ar');
    expect($arabic)->toMatchArray(['find' => 'الفرع', 'replace' => 'مركز الخدمة'])
        ->and($arabic['exceptions'])->toContain('اسم الفرع')->not->toContain('رقم الحساب')
        ->and($arabic['counts'])->toBe(['occurrences' => 1, 'documents' => 1]);

    expect($outside['result']['kind'])->toBe('change')
        ->and($this->calls)->toHaveCount(0)
        ->and($rule['pairs'][0])->toMatchArray(['find' => 'סניף', 'replace' => 'מרכז שירות'])
        ->and($rule['exceptions'])->toContain('שם הסניף', 'מספר הסניף')
        ->and(($this->names)($run->scopedDocumentIds()))->toBe(['a.pdf', 'c.pdf', 'e.pdf'])
        ->and($run->instruction)->toBe('החליפו "סניף" ב"מרכז שירות"');

    $everywhere = ($this->ask)('החליפו "סניף" ב"מרכז שירות" — גם בפרטי הבנק');
    $all = StudioRun::findOrFail($everywhere['result']['run']['id']);
    expect(collect($all->plan['rules'])->firstWhere('type', 'replace_text')['exceptions'] ?? [])->not->toContain('שם הסניף')
        ->and(collect($all->plan['rules'])->firstWhere('language', 'ar')['exceptions'] ?? [])->not->toContain('اسم الفرع')
        ->and(collect($all->plan['rules'])->firstWhere('language', 'ar')['counts'])->toBe(['occurrences' => 2, 'documents' => 1])
        ->and(($this->names)($all->scopedDocumentIds()))->toBe(['a.pdf', 'b.pdf', 'c.pdf', 'e.pdf'])
        ->and($this->calls)->toHaveCount(0);
});

it('leaves a word no bank detail holds, and a request not in that shape, to the model', function () {
    $this->understood[] = StudioFakes::understood('clarify', ['clarify' => ['question_he' => 'מה להחליף?', 'options' => []]]);
    ($this->ask)('החליפו "טופס" ב"בקשה"');
    $this->understood[] = StudioFakes::understood('clarify', ['clarify' => ['question_he' => 'מה להחליף?', 'options' => []]]);
    ($this->ask)('תחליפו את הסניף במרכז שירות');
    // "שם" is in "שם הסניף" too, and in every form beside it: not a bank word.
    $this->understood[] = StudioFakes::understood('clarify', ['clarify' => ['question_he' => 'מה להחליף?', 'options' => []]]);
    ($this->ask)('החליפו "שם" ב"שם מלא"');

    expect($this->calls)->toHaveCount(3);
});

it('counts the Arabic forms in each answer as the plan\'s Arabic row changes them, and keeps their bank labels', function () {
    // An engine that writes Arabic, so the plan's Arabic row changes forms.
    \Illuminate\Support\Facades\Cache::put('studio:docs-engine-version', '0.5.3.12', now()->addMinutes(5));
    Cache::put(StudioEquivalents::rememberedKey($this->workspace->id, 'סניף', 'find'), [['language' => 'ar', 'phrase' => 'الفرع']], now()->addDay());
    Cache::put(StudioEquivalents::rememberedKey($this->workspace->id, 'מרכז שירות', 'new_text'), [['language' => 'ar', 'phrase' => 'مركز الخدمة']], now()->addDay());
    $more = [
        'f.pdf' => 'يجب تقديم النموذج في الفرع الأقرب.',
        'g.pdf' => "تفاصيل الحساب: اسم الفرع: ____ رقم الحساب: ____",
    ];
    $pages = 10;
    foreach ($more as $name => $text) {
        $this->texts[$name] = $text;
        $this->ids[$name] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    }

    $asked = ($this->ask)('החליפו "סניף" ב"מרכז שירות"')['result'];
    // In Hebrew a, c, e outside the labels, b in them only; in Arabic e and f outside, g in them only.
    expect(($this->names)($asked['options'][0]['document_ids']))->toBe(['a.pdf', 'c.pdf', 'e.pdf', 'f.pdf'])
        ->and(($this->names)($asked['options'][1]['document_ids']))->toBe(['a.pdf', 'b.pdf', 'c.pdf', 'e.pdf', 'f.pdf', 'g.pdf']);

    $outside = ($this->ask)('החליפו "סניף" ב"מרכז שירות" — בלי פרטי הבנק');
    $run = StudioRun::findOrFail($outside['result']['run']['id']);
    // The plan changes the forms the answer counted: none whose only "סניף" or "الفرع" is a bank label's.
    expect(($this->names)($run->scopedDocumentIds()))->toBe(($this->names)($asked['options'][0]['document_ids']))
        ->and($this->calls)->toHaveCount(0);
});

it('asks nothing where no bank label holds the word as written, and the model reads it', function () {
    $this->understood[] = StudioFakes::understood('clarify', ['clarify' => ['question_he' => 'מה להחליף?', 'options' => []]]);
    // "מספר חשבון" holds "חשבון", never "לחשבון": both answers would change the same forms.
    ($this->ask)('החליפו "לחשבון" ב"לחשבונית"');

    expect($this->calls)->toHaveCount(1);
});

/*
 * The API review (October 23): the question was asked only where fewer forms
 * say the word outside the bank labels than say it at all. Where every form
 * that prints "שם הסניף" also says "לסניף" elsewhere, the two answers change
 * the same forms but not the same words, and it was never asked: B-F06 again.
 */
it('asks where the word as written sits in a bank label, even when each such form says it outside one too', function () {
    $id = $this->postJson(route('studio.chat.store', $this->workspace), [
        'message' => 'החליפו "סניף" ב"מרכז שירות"',
        'scope' => ['document_ids' => [$this->ids['a.pdf'], $this->ids['c.pdf']]],
    ])->assertStatus(202)->json('turn.id');
    $asked = $this->getJson(route('studio.chat.turns.show', [$this->workspace, $id]))->assertOk()->json('turn.result');

    expect($asked['kind'])->toBe('clarify')
        ->and($this->calls)->toHaveCount(0)
        ->and($asked['question_he'])->toBe('המילה "סניף" מופיעה בטפסים גם בפרטי חשבון הבנק, כמו "שם הסניף" ו"מספר הסניף". להחליף אותה גם שם?')
        // The same two forms either way; "everywhere" changes the labels in them too.
        ->and(array_column($asked['options'], 'label_he'))->toBe(['רק מחוץ לפרטי הבנק (2 טפסים)', 'בכל מקום, גם בפרטי הבנק (2 טפסים)']);
});

/*
 * The API review (October 23): each answer counted the Arabic forms whenever
 * the word's Arabic was known, while the plan's Arabic row, with no Arabic of
 * the new text, is off and changes none of them.
 */
it('counts the Arabic forms only where the plan\'s Arabic row changes them: the new text\'s Arabic known too', function () {
    \Illuminate\Support\Facades\Cache::put('studio:docs-engine-version', '0.5.3.12', now()->addMinutes(5));
    // The word's Arabic known, the new text's not: the plan's Arabic row is off.
    Cache::put(StudioEquivalents::rememberedKey($this->workspace->id, 'סניף', 'find'), [['language' => 'ar', 'phrase' => 'الفرع']], now()->addDay());
    $this->texts['f.pdf'] = 'يجب تقديم النموذج في الفرع الأقرب.';
    $this->ids['f.pdf'] = $this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('f.pdf', DocumentFixtures::pdf(20))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id');

    $asked = ($this->ask)('החליפו "סניף" ב"מרכז שירות"')['result'];
    expect(($this->names)($asked['options'][0]['document_ids']))->toBe(['a.pdf', 'c.pdf', 'e.pdf'])
        ->and(($this->names)($asked['options'][1]['document_ids']))->toBe(['a.pdf', 'b.pdf', 'c.pdf', 'e.pdf']);

    // As the plan made from the answer changes them.
    $outside = ($this->ask)('החליפו "סניף" ב"מרכז שירות" — בלי פרטי הבנק');
    expect(($this->names)(StudioRun::findOrFail($outside['result']['run']['id'])->scopedDocumentIds()))->toBe(['a.pdf', 'c.pdf', 'e.pdf']);
});
