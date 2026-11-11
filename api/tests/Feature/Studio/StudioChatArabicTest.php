<?php

use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioRun;
use App\Service\Studio\StudioEquivalents;
use App\Service\Studio\StudioPlan;
use App\Service\Studio\StudioQuerySentence;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/*
 * R4 #1a, Hebrew and Arabic, always and said out loud: a question covers
 * both of the library's languages whatever language it is asked in. The
 * model proposes each term's equivalent; the library confirms it; the
 * answer says how many forms say it in each language, with the Arabic term
 * shown and editable, and «רק בעברית» / «רק בערבית» narrows it.
 */
const ARABIC_DOCUMENTS = [
    'he.pdf' => 'יש להגיש את הבקשה למוסד לביטוח לאומי.',
    // Its shadda, a proclitic, and an alef with hamza.
    'ar.pdf' => 'يرجى تقديم الطلب لمؤسّسة التأمين الوطني في أقرب فرع.',
    // Stored as presentation forms, as 53 of BTL's Arabic PDFs are.
    'pf.pdf' => 'ﻣﺆﺳﺴﺔ ﺍﻟﺘﺄﻣﻴﻦ ﺍﻟﻮﻃﻨﻲ',
    'both.pdf' => "המוסד לביטוח לאומי\nمؤسسة التأمين الوطني",
    'other.pdf' => 'وزارة الصحة. משרד הבריאות.',
];

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect([
        'text' => ARABIC_DOCUMENTS[(string) $request['filename']],
        'text_excerpt' => ARABIC_DOCUMENTS[(string) $request['filename']],
    ])]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();
    $this->ids = [];
    $pages = 0;
    foreach (array_keys(ARABIC_DOCUMENTS) as $name) {
        $this->ids[$name] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
            'paths' => ['כללי/' . $name],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    }

    $this->understood = [];
    StudioFakes::llm(fn (ScriptedCompleter $call) => array_shift($this->understood) ?? throw new RuntimeException('no scripted understanding'));
    $this->name = fn (array $equivalents) => StudioFakes::understood('question', [
        'query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np')]]),
        'equivalents' => $equivalents,
    ]);
    $this->ask = function (string $message): array {
        $id = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => $message])->assertStatus(202)->json('turn.id');

        return $this->getJson(route('studio.chat.turns.show', [$this->workspace, $id]))->assertOk()->json('turn') + ['id' => $id];
    };
    $this->query = fn (array $query) => $this->postJson(route('studio.query', $this->workspace), ['query' => $query])->assertOk()->json();
});

it('reads Arabic as the engine does, and shows each match as the form prints it', function () {
    // The engine's own vectors run in StudioArabicTest; here, what a person sees of them.
    $this->understood[] = ($this->name)([['of' => 'המוסד לביטוח לאומי', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']]);

    $result = ($this->ask)('באילו טפסים כתוב המוסד לביטוח לאומי?')['result'];
    $shown = fn (string $name) => collect($result['documents'])->firstWhere('id', $this->ids[$name])['snippets'][0];
    $highlighted = static function (array $snippet): string {
        [$from, $to] = $snippet['highlights'][0];

        return mb_convert_encoding(substr(mb_convert_encoding($snippet['text'], 'UTF-16LE', 'UTF-8'), $from * 2, ($to - $from) * 2), 'UTF-8', 'UTF-16LE');
    };

    // Its shadda and its hamza kept, the proclitic ل with it; presentation forms as stored.
    expect($highlighted($shown('ar.pdf')))->toBe('لمؤسّسة التأمين الوطني')
        ->and($shown('ar.pdf')['text'])->toBe(ARABIC_DOCUMENTS['ar.pdf'])
        ->and($highlighted($shown('pf.pdf')))->toBe('ﻣﺆﺳﺴﺔ ﺍﻟﺘﺄﻣﻴﻦ ﺍﻟﻮﻃﻨﻲ')
        // The Hebrew first, then the Arabic.
        ->and(collect($result['documents'])->firstWhere('id', $this->ids['both.pdf'])['match_count'])->toBe(2)
        ->and($highlighted($shown('both.pdf')))->toBe('המוסד לביטוח לאומי');
});

it('answers a question in both languages, with the Arabic term the library prints, and how many forms say it in each', function () {
    $this->understood[] = ($this->name)([['of' => 'המוסד לביטוח לאומי', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']]);

    $turn = ($this->ask)('באילו טפסים כתוב המוסד לביטוח לאומי?');
    $result = $turn['result'];

    expect($result['count'])->toBe(4)
        ->and($result['document_ids'])->toEqualCanonicalizing([$this->ids['he.pdf'], $this->ids['ar.pdf'], $this->ids['pf.pdf'], $this->ids['both.pdf']])
        ->and($result['query']['all'][0]['equivalents'])->toBe([['language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني', 'count' => 3]])
        // Each form once: the parts add up to the count.
        ->and($result['by_language'])->toBe(['he' => 1, 'ar' => 2, 'both' => 1])
        ->and($result['languages_he'])->toBe('4 טפסים: 1 בעברית · 2 בערבית · 1 בשתי השפות')
        ->and($result['answer_he'])->toContain('"המוסד לביטוח לאומי" (ובערבית "مؤسسة التأمين الوطني")')
        ->and(collect($result['documents'])->firstWhere('id', $this->ids['both.pdf'])['languages'])->toBe(['he', 'ar'])
        ->and(collect($result['documents'])->firstWhere('id', $this->ids['pf.pdf'])['languages'])->toBe(['ar'])
        ->and(collect($result['reading'])->firstWhere('kind', 'phrase')['equivalents'])->toBe([['position' => 0, 'language' => 'ar', 'text' => 'مؤسسة التأمين الوطني', 'count' => 3]]);
});

it('never shows an equivalent the library does not print, nor one in the same language', function () {
    $this->understood[] = ($this->name)([
        ['of' => 'המוסד לביטוח לאומי', 'language' => 'ar', 'phrase' => 'هيئة غير موجودة'],
        ['of' => 'המוסד לביטוח לאומי', 'language' => 'he', 'phrase' => 'הביטוח הלאומי'],
    ]);

    $result = ($this->ask)('באילו טפסים כתוב המוסד לביטוח לאומי?')['result'];

    expect($result['count'])->toBe(2)
        ->and($result['query']['all'][0])->not->toHaveKey('equivalents')
        ->and($result)->not->toHaveKey('by_language');
});

it('narrows to one language, and counts an Arabic term as the person edits it', function () {
    $this->understood[] = ($this->name)([['of' => 'המוסד לביטוח לאומי', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']]);
    $query = ($this->ask)('באילו טפסים כתוב המוסד לביטוח לאומי?')['result']['query'];

    $arabic = ($this->query)(['languages' => ['ar']] + $query);
    expect($arabic['count'])->toBe(3)
        ->and($arabic['by_language'])->toBe(['he' => 0, 'ar' => 3, 'both' => 0])
        ->and($arabic['languages_he'])->toBe('3 טפסים בערבית')
        ->and(collect($arabic['reading'])->last())->toMatchArray(['kind' => 'filter', 'filter' => 'languages', 'text' => 'רק בערבית']);

    $hebrew = ($this->query)(['languages' => ['he']] + $query);
    expect($hebrew['count'])->toBe(2)->and($hebrew['languages_he'])->toBe('2 טפסים בעברית');

    // The person writes the Arabic term otherwise: counted as written.
    $query['all'][0]['equivalents'] = [['language' => 'ar', 'phrase' => 'التأمين الوطني']];
    $edited = ($this->query)($query);
    expect($edited['query']['all'][0]['equivalents'])->toBe([['language' => 'ar', 'phrase' => 'التأمين الوطني', 'count' => 3]])
        ->and($edited['count'])->toBe(4);
});

it('saves a question asked in both languages as the question it answered, with the same count, and a language it was narrowed to', function () {
    $this->understood[] = ($this->name)([['of' => 'המוסד לביטוח לאומי', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']]);
    $turn = ($this->ask)('באילו טפסים כתוב המוסד לביטוח לאומי?');
    expect($turn['result']['count'])->toBe(4);

    $check = $this->postJson(route('studio.checks.store', $this->workspace), ['message_id' => $turn['id']])->assertCreated()->json('check');
    $listed = collect($this->getJson(route('studio.checks.index', $this->workspace))->json('checks'))->firstWhere('id', $check['id']);
    expect($check['count'])->toBe(4)->and($listed['count'])->toBe(4);

    // Narrowed to Arabic in the sentence, and pinned as the page pins an edited reading: counted in Arabic only.
    $narrowed = ($this->query)(['languages' => ['ar']] + $turn['result']['query']);
    expect($narrowed['count'])->toBe(3);
    $arabic = $this->postJson(route('studio.checks.store', $this->workspace), [
        'kind' => $narrowed['check']['kind'], 'params' => $narrowed['check']['params'], 'label_he' => $narrowed['check']['label_he'],
    ])->assertCreated();
    expect($arabic->json('check.count'))->toBe(3)->and($arabic->json('check.id'))->not->toBe($check['id']);
});

it('answers a question asked in Arabic in Hebrew too', function () {
    $this->understood[] = StudioFakes::understood('question', [
        'query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('مؤسسة التأمين الوطني', 'none')]]),
        'equivalents' => [['of' => 'مؤسسة التأمين الوطني', 'language' => 'he', 'phrase' => 'המוסד לביטוח לאומי']],
    ]);

    $result = ($this->ask)('أي النماذج تذكر مؤسسة التأمين الوطني؟')['result'];

    expect($result['count'])->toBe(4)
        ->and($result['by_language'])->toBe(['he' => 1, 'ar' => 2, 'both' => 1])
        ->and($result['answer_he'])->toContain('(ובעברית "המוסד לביטוח לאומי")');
});

it('answers in both languages every time, also when the model gave no equivalent this once (one question, one answer)', function () {
    $this->understood[] = ($this->name)([['of' => 'המוסד לביטוח לאומי', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']]);
    $this->understood[] = ($this->name)([]);

    $first = ($this->ask)('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?');
    $again = ($this->ask)('אילו טפסים עוד מזכירים את המוסד לביטוח לאומי?');

    expect($again['result']['count'])->toBe($first['result']['count'])->toBe(4)
        ->and($again['result']['by_language'])->toBe($first['result']['by_language'])
        ->and($again['result']['query']['all'][0]['equivalents'])->toBe([['language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني', 'count' => 3]])
        ->and(StudioChatMessage::findOrFail($again['id'])->trace['equivalents_remembered'])->toBe(['המוסד לביטוח לאומי']);

    // Off, each answer is the model's own.
    config(['studio.chat.remember_equivalents' => false]);
    $this->understood[] = ($this->name)([]);
    expect(($this->ask)('איפה עוד כתוב המוסד לביטוח לאומי?')['result']['count'])->toBe(2);
});

it('answers a question the model never read in both languages, from the workspace\'s own names, as the model\'s answer is', function () {
    app(\App\Service\Studio\StudioProfile::class)->put($this->workspace, ['equivalents' => [['he' => 'המוסד לביטוח לאומי', 'ar' => 'مؤسسة التأمين الوطني']]]);
    $this->understood[] = ($this->name)([]);
    $understood = ($this->ask)('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?');

    config(['studio.chat.understanding_cache' => false]);
    StudioFakes::llm(fn () => throw new RuntimeException('cURL error 28: Operation timed out after 25001 milliseconds'));
    $stalled = ($this->ask)('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?');

    expect(StudioChatMessage::findOrFail($stalled['id'])->trace)->toMatchArray(['fallback' => 'literal', 'equivalents_profile' => ['המוסד לביטוח לאומי']])
        ->and($stalled['result']['count'])->toBe($understood['result']['count'])->toBe(4)
        ->and($stalled['result']['by_language'])->toBe($understood['result']['by_language'])->toBe(['he' => 1, 'ar' => 2, 'both' => 1])
        ->and($stalled['result']['query']['all'][0])->toMatchArray([
            'phrase' => 'המוסד לביטוח לאומי',
            'morphology' => 'he_definite_np',
            'equivalents' => [['language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني', 'count' => 3]],
        ]);
});

it('keeps a question with no Arabic side as it was answered before', function () {
    $this->understood[] = ($this->name)([]);

    $result = ($this->ask)('באילו טפסים כתוב המוסד לביטוח לאומי?')['result'];

    expect($result['count'])->toBe(2)
        ->and($result)->not->toHaveKey('by_language')
        ->and($result['query']['all'][0])->not->toHaveKey('equivalents')
        ->and(collect($result['documents'])->first())->not->toHaveKey('languages');
});

it('says the split with no third part when no form says it in both, and still adds up', function () {
    $this->understood[] = ($this->name)([['of' => 'המוסד לביטוח לאומי', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']]);
    $query = ($this->ask)('באילו טפסים כתוב המוסד לביטוח לאומי?')['result']['query'];

    // The forms that do not say it in Hebrew: Arabic ones alone.
    $query['all'][] = ['not' => ['phrase' => 'המוסד לביטוח לאומי', 'morphology' => 'he_definite_np']];
    $arabicOnly = ($this->query)($query);
    expect($arabicOnly['count'])->toBe(2)
        ->and($arabicOnly['by_language'])->toBe(['he' => 0, 'ar' => 2, 'both' => 0])
        ->and($arabicOnly['languages_he'])->toBe('2 טפסים: 0 בעברית · 2 בערבית');

    expect(StudioQuerySentence::languages(['he' => 120, 'ar' => 18, 'both' => 0]))->toBe('138 טפסים: 120 בעברית · 18 בערבית')
        ->and(StudioQuerySentence::languages(['he' => 120, 'ar' => 18, 'both' => 4]))->toBe('142 טפסים: 120 בעברית · 18 בערבית · 4 בשתי השפות')
        ->and(StudioQuerySentence::languages(['he' => 0, 'ar' => 1, 'both' => 0], ['ar']))->toBe('טופס אחד בערבית');
});

/*
 * R4 #1b: a change in Hebrew has its Arabic row, right under it - the Arabic
 * the library prints, and the model's Arabic of the new text, which the
 * person edits. Until the engine writes Arabic the row is locked: counted,
 * said, never sent, its forms not in the run.
 */
describe('a change\'s Arabic row', function () {
    beforeEach(function () {
        $this->rename = fn (array $equivalents) => StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np')],
            'ops' => [['op' => 'rename_entity', 'find' => ['המוסד לביטוח לאומי'], 'new_text' => 'הביטוח הלאומי', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
            'equivalents' => $equivalents,
        ]);
        $this->bothNames = [
            ['of' => 'המוסד לביטוח לאומי', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني'],
            ['of' => 'הביטוח הלאומי', 'language' => 'ar', 'phrase' => 'التأمين الوطني'],
        ];
        $this->change = function (): array {
            $turn = ($this->ask)('שנו את המוסד לביטוח לאומי להביטוח הלאומי');

            return $this->getJson(route('studio.runs.show', [$this->workspace, $turn['result']['run']['id']]))->assertOk()->json('run');
        };
        $this->patchRow = fn (string $runId, array $patch) => collect($this->patchJson(route('studio.runs.plan', [$this->workspace, $runId]), ['rules' => [$patch]])
            ->assertOk()->json('run.plan.rules'))->firstWhere('id', $patch['id']);
        // The engine from now on, asked its version again: answering with this one, or not answering at all (null).
        $this->engineAt = function (?string $version): void {
            StudioFakes::engine(['healthz' => $version === null ? Http::failedConnection() : ['status' => 'ok', 'engine_version' => $version]]);
            Cache::forget('studio:docs-engine-version');
        };
        $this->applied = function (array &$sent): void {
            StudioFakes::engine(['apply' => function (Request $request) use (&$sent) {
                $sent[] = array_column((array) ($request['plan']['rules'] ?? []), 'language');

                return ['engine_version' => '0.5.3.7', 'changed' => false, 'ops' => [], 'qa' => ['grade' => 'green', 'checks' => [], 'reasons_he' => []], 'previews' => []];
            }]);
        };
    });

    it('counts the Arabic in its own row and leaves it as it is while the engine does not write Arabic', function () {
        $this->understood[] = ($this->rename)($this->bothNames);
        $run = ($this->change)();
        $plan = $run['plan'];
        $hebrew = collect($plan['rules'])->firstWhere('language', 'he');
        $arabic = collect($plan['rules'])->firstWhere('language', 'ar');
        $variants = collect($arabic['variants'])->keyBy('text');

        expect($plan['arabic_write'])->toBeFalse()
            ->and(array_column($plan['rules'], 'id'))->toBe([$hebrew['id'], $hebrew['id'] . 'ar'])
            ->and($arabic)->toMatchArray([
                'type' => 'rename_entity',
                'find' => 'مؤسسة التأمين الوطني',
                'replace' => 'التأمين الوطني',
                'morphology' => 'ar_proclitics',
                'of_rule' => $hebrew['id'],
                'enabled' => false,
                'locked' => true,
                'counts' => ['occurrences' => 3, 'documents' => 3],
                'note_he' => 'בערבית נמצאו 3 מופעים ב-3 טפסים. בשינוי הזה הם יישארו כמו שהם.',
                'summary_he' => 'בערבית: להחליף את "مؤسسة التأمين الوطني" ב"التأمين الوطني".',
            ])
            ->and($arabic['document_ids'])->toEqualCanonicalizing([$this->ids['ar.pdf'], $this->ids['pf.pdf'], $this->ids['both.pdf']])
            // Each spelling with its proclitics, as its forms print it, and the replacement it takes.
            ->and($variants['مؤسسة التأمين الوطني'])->toMatchArray(['count' => 2, 'documents' => 2, 'replace' => 'التأمين الوطني'])
            ->and($variants['لمؤسّسة التأمين الوطني'])->toMatchArray(['count' => 1, 'replace' => 'للتأمين الوطني'])
            ->and($variants['لمؤسّسة التأمين الوطني']['samples'][0]['context'])->toContain('⟦لمؤسّسة التأمين الوطني⟧')
            // None of the plan's changes: not in its lead, never sent, its forms not in the run.
            ->and($plan['summary_he'])->toBe('הבנו: להחליף את "המוסד לביטוח לאומי" ב"הביטוח הלאומי".')
            ->and(array_column(StudioPlan::executable($plan)['rules'], 'id'))->toBe([$hebrew['id']])
            ->and($run['scope']['document_count'])->toBe(2);

        // It cannot be turned on; its Arabic is the person's to edit, and kept counted.
        $row = ($this->patchRow)($run['id'], ['id' => $arabic['id'], 'enabled' => true, 'replace' => 'التأمين الوطني العام']);
        expect($row)->toMatchArray(['enabled' => false, 'locked' => true, 'replace' => 'التأمين الوطني العام', 'counts' => ['occurrences' => 3, 'documents' => 3]])
            ->and(collect($row['variants'])->firstWhere('text', 'لمؤسّسة التأمين الوطني')['replace'])->toBe('للتأمين الوطني العام');
    });

    it('shows each Arabic spelling as most of its forms print it, and its replacement as the engine writes it there', function () {
        // A form that writes التأمين without its hamza, as some of BTL's do.
        StudioFakes::engine(['inspect' => fn () => StudioFakes::inspect([
            'text' => 'يرسل الطلب إلى الفرع ولمؤسسة التامين الوطني، وتحتفظ به مؤسسة التامين الوطني.',
            'text_excerpt' => 'يرسل الطلب إلى الفرع ولمؤسسة التامين الوطني، وتحتفظ به مؤسسة التامين الوطني.',
        ])]);
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent('nohamza.pdf', DocumentFixtures::pdf(7))],
            'paths' => ['כללי/nohamza.pdf'],
        ], ['Accept' => 'application/json'])->assertSuccessful();
        $this->understood[] = ($this->rename)($this->bothNames);
        $run = ($this->change)();
        $arabic = collect($run['plan']['rules'])->firstWhere('language', 'ar');
        $variants = collect($arabic['variants'])->keyBy('text');

        expect($arabic['counts'])->toBe(['occurrences' => 5, 'documents' => 4])
            // Two forms print it with its hamza, one without: shown as the two do.
            ->and($variants['مؤسسة التأمين الوطني'])->toMatchArray(['count' => 3, 'replace' => 'التأمين الوطني'])
            // Only this form says «ولمؤسسة»: its own spelling, and the engine's replacement there.
            ->and($variants['ولمؤسسة التامين الوطني'])->toMatchArray(['count' => 1, 'replace' => 'وللتامين الوطني']);

        $row = ($this->patchRow)($run['id'], ['id' => $arabic['id'], 'replace' => 'التأمين الوطني العام']);
        expect(collect($row['variants'])->firstWhere('text', 'ولمؤسسة التامين الوطني')['replace'])->toBe('وللتامين الوطني العام');
    });

    it('edits a plan kept from before R4, whose Arabic spellings carry no proclitics', function () {
        $this->understood[] = ($this->rename)($this->bothNames);
        $run = ($this->change)();
        $stored = StudioRun::findOrFail($run['id']);
        $plan = $stored->plan;
        foreach ($plan['rules'] as $index => $rule) {
            if (($rule['language'] ?? 'he') === 'ar') {
                $plan['rules'][$index]['variants'] = array_map(static fn (array $variant) => array_diff_key($variant, ['conj' => true, 'prep' => true]), $rule['variants']);
                $arabicId = $rule['id'];
            }
        }
        $stored->forceFill(['plan' => $plan, 'plan_hash' => StudioPlan::hash($plan)])->save();

        // Its count kept, each spelling's replacement as written (no 500).
        $row = ($this->patchRow)($run['id'], ['id' => $arabicId, 'replace' => 'التأمين الوطني العام']);
        expect($row['counts'])->toBe(['occurrences' => 3, 'documents' => 3])
            ->and(collect($row['variants'])->firstWhere('text', 'مؤسسة التأمين الوطني')['replace'])->toBe('التأمين الوطني العام');
    });

    it('looks a name\'s Arabic up in the forms that say it when nothing else gives it, once switched on, and keeps only what they print', function () {
        \App\Service\Studio\StudioArabicLookup::switchTo(true, 'test');
        $health = fn (array $equivalents = []) => StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('משרד הבריאות', 'he_definite_np')],
            'ops' => [['op' => 'rename_entity', 'find' => ['משרד הבריאות'], 'new_text' => 'משרד הבריאות והרווחה', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
            'equivalents' => $equivalents,
        ]);
        $asked = new ArrayObject();
        $answers = [];
        StudioFakes::llm(function (ScriptedCompleter $call) use ($asked, &$answers) {
            if (StudioFakes::isArabicLookup($call)) {
                $asked->append($call->userText());
            }

            return array_shift($answers) ?? throw new RuntimeException('no scripted answer');
        });
        $rename = function () {
            $turn = ($this->ask)('שנו את משרד הבריאות למשרד הבריאות והרווחה');
            $rules = $this->getJson(route('studio.runs.show', [$this->workspace, $turn['result']['run']['id']]))->assertOk()->json('run.plan.rules');

            return [StudioChatMessage::findOrFail($turn['id'])->trace, collect($rules)->where('language', 'ar')->values()];
        };

        // «وزارة الصحة» is what the form that says «משרד הבריאות» prints: its row, and the model's new name.
        $answers = [$health(), ['names' => [['id' => 'n1', 'find_ar' => 'وزارة الصحة', 'new_text_ar' => 'وزارة الصحة والرفاه']]]];
        [$trace, $arabic] = $rename();
        expect($asked)->toHaveCount(1)
            ->and($asked[0])->toContain('hebrew="משרד הבריאות"')->toContain('new_hebrew="משרד הבריאות והרווחה"')->toContain('<passage>وزارة الصحة</passage>')
            ->and($arabic)->toHaveCount(1)
            ->and($arabic[0])->toMatchArray(['find' => 'وزارة الصحة', 'replace' => 'وزارة الصحة والرفاه', 'counts' => ['occurrences' => 1, 'documents' => 1], 'looked_up' => true])
            ->and($trace['arabic_lookup']['kept'])->toBe(['find: משרד הבריאות → وزارة الصحة', 'new_text: משרד הבריאות והרווחה → وزارة الصحة والرفاه'])
            ->and(collect($trace['calls'])->pluck('call')->all())->toContain('arabic_lookup');

        // Never remembered: a name no person has seen is looked up again, and its row says so again.
        $answers = [$health(), ['names' => [['id' => 'n1', 'find_ar' => 'وزارة الصحة', 'new_text_ar' => 'وزارة الصحة والرفاه']]]];
        [$trace, $arabic] = $rename();
        expect($asked)->toHaveCount(2)
            ->and($arabic[0])->toMatchArray(['find' => 'وزارة الصحة', 'looked_up' => true])
            ->and(\App\Service\Studio\StudioEquivalents::remembered($this->workspace->id, 'משרד הבריאות', 'find'))->toBe([]);

        // An Arabic name no form prints is dropped, never a row.
        $answers = [$health(), ['names' => [['id' => 'n1', 'find_ar' => 'وزارة الصحة العامة', 'new_text_ar' => 'وزارة الصحة والرفاه']]]];
        [$trace, $arabic] = $rename();
        expect($arabic)->toBeEmpty()
            ->and($trace['arabic_lookup'])->toMatchArray(['kept' => [], 'dropped' => ['وزارة الصحة العامة']]);
    });

    it('changes the Arabic too once the engine writes it, and only counts it again when its Arabic is emptied', function () {
        config(['studio.plan.arabic_write_from' => '0.5.3.7']);
        Cache::put('studio:docs-engine-version', '0.5.3.7', now()->addMinutes(5));
        $this->understood[] = ($this->rename)($this->bothNames);
        $run = ($this->change)();
        $plan = $run['plan'];
        $arabic = collect($plan['rules'])->firstWhere('language', 'ar');

        expect($plan['arabic_write'])->toBeTrue()
            ->and($arabic)->toMatchArray(['enabled' => true, 'locked' => false, 'note_he' => 'הנוסח החדש בערבית הוצע אוטומטית. כדאי לבדוק אותו לפני ההפעלה.'])
            ->and($arabic['summary_he'])->toBe('בערבית: להחליף את "مؤسسة التأمين الوطني" ב"التأمين الوطني" — 3 מופעים ב-3 טפסים.')
            ->and($plan['summary_he'])->toBe('הבנו: להחליף את "המוסד לביטוח לאומי" ב"הביטוח הלאומי" ובערבית: להחליף את "مؤسسة التأمين الوطني" ב"التأمين الوطني".')
            ->and(collect(StudioPlan::executable($plan)['rules'])->firstWhere('language', 'ar'))->toMatchArray([
                'type' => 'rename_entity', 'find' => 'مؤسسة التأمين الوطني', 'replace' => 'التأمين الوطني', 'morphology' => 'ar_proclitics',
            ])
            ->and($run['scope']['document_count'])->toBe(4);

        $row = ($this->patchRow)($run['id'], ['id' => $arabic['id'], 'replace' => '']);
        expect($row)->toMatchArray([
            'enabled' => false, 'locked' => true, 'replace' => '',
            'note_he' => 'בערבית נמצאו 3 מופעים ב-3 טפסים. כדי לשנות גם אותם, כתבו כאן את הנוסח החדש בערבית.',
            'summary_he' => 'בערבית: "مؤسسة التأمين الوطني".',
        ])
            ->and(StudioRun::findOrFail($run['id'])->scopedDocumentIds())->toEqualCanonicalizing([$this->ids['he.pdf'], $this->ids['both.pdf']]);
    });

    it('switches an Arabic row with its Hebrew change, and takes back the proposed Arabic when the new text changes', function () {
        config(['studio.plan.arabic_write_from' => '0.5.3.7']);
        Cache::put('studio:docs-engine-version', '0.5.3.7', now()->addMinutes(5));
        $this->understood[] = ($this->rename)($this->bothNames);
        $run = ($this->change)();
        $hebrew = collect($run['plan']['rules'])->firstWhere('language', 'he');
        $arabic = collect($run['plan']['rules'])->firstWhere('language', 'ar');
        $rules = fn (array $patch) => collect($this->patchJson(route('studio.runs.plan', [$this->workspace, $run['id']]), ['rules' => [$patch]])
            ->assertOk()->json('run.plan.rules'))->keyBy('id');
        expect($arabic['enabled'])->toBeTrue();

        // Off with its Hebrew change, and on again with it: never a run that changes only the Arabic.
        expect($rules(['id' => $hebrew['id'], 'enabled' => false])[$arabic['id']]['enabled'])->toBeFalse()
            ->and(StudioPlan::executable(StudioRun::findOrFail($run['id'])->plan)['rules'])->toBe([])
            ->and($rules(['id' => $hebrew['id'], 'enabled' => true])[$arabic['id']]['enabled'])->toBeTrue();

        // A new Hebrew wording: the model's Arabic of the old one taken back, for the person to write.
        expect($rules(['id' => $hebrew['id'], 'replace' => 'הביטוח הלאומי לישראל'])[$arabic['id']])->toMatchArray(['replace' => '', 'enabled' => false, 'locked' => true]);

        // Arabic the person wrote stays when the Hebrew changes again.
        $rules(['id' => $arabic['id'], 'replace' => 'التأمين الوطني الإسرائيلي']);
        expect($rules(['id' => $hebrew['id'], 'replace' => 'הביטוח הלאומי'])[$arabic['id']]['replace'])->toBe('التأمين الوطني الإسرائيلي');
    });

    it('keeps a statute named after the Arabic name it changes, as the Hebrew row keeps its own', function () {
        $law = "פנו אל הביטוח הלאומי.\nيحق لك بموجب قانون التأمين الوطني أن تطلب من التأمين الوطني دفع المخصصات.";
        StudioFakes::engine(['inspect' => function (Request $request) use ($law) {
            $text = (string) $request['filename'] === 'law.pdf' ? $law : ARABIC_DOCUMENTS[(string) $request['filename']];

            return StudioFakes::inspect(['text' => $text, 'text_excerpt' => $text]);
        }]);
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent('law.pdf', DocumentFixtures::pdf(9))],
            'paths' => ['כללי/law.pdf'],
        ], ['Accept' => 'application/json'])->assertSuccessful();
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('הביטוח הלאומי', 'he_definite_np')],
            'ops' => [['op' => 'rename_entity', 'find' => ['הביטוח הלאומי'], 'new_text' => 'המוסד לביטוח לאומי', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
            'equivalents' => [
                ['of' => 'הביטוח הלאומי', 'language' => 'ar', 'phrase' => 'التأمين الوطني'],
                ['of' => 'המוסד לביטוח לאומי', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني'],
            ],
        ]);

        $turn = ($this->ask)('שנו את הביטוח הלאומי להמוסד לביטוח לאומי');
        $arabic = collect($this->getJson(route('studio.runs.show', [$this->workspace, $turn['result']['run']['id']]))->assertOk()->json('run.plan.rules'))->firstWhere('language', 'ar');

        expect($arabic['find'])->toBe('التأمين الوطني')
            ->and($arabic['exceptions'])->toContain('قانون التأمين الوطني')
            ->and(collect($arabic['exception_counts'])->firstWhere('phrase', 'قانون التأمين الوطني')['count'])->toBe(1);
    });

    it('gives a change its Arabic row again when the model gave no equivalent this once', function () {
        $this->understood[] = ($this->rename)($this->bothNames);
        $this->understood[] = ($this->rename)([]);

        $first = collect(($this->change)()['plan']['rules'])->firstWhere('language', 'ar');
        $again = collect(($this->change)()['plan']['rules'])->firstWhere('language', 'ar');

        expect($again)->toMatchArray(['find' => $first['find'], 'replace' => $first['replace'], 'counts' => $first['counts'], 'note_he' => $first['note_he']]);
    });

    it('lets a row with no Arabic of the new text be switched on once the person writes it, and keeps it off until then', function () {
        config(['studio.plan.arabic_write_from' => '0.5.3.7']);
        Cache::put('studio:docs-engine-version', '0.5.3.7', now()->addMinutes(5));
        // The model gave the old name's Arabic, not the new one's.
        $this->understood[] = ($this->rename)([$this->bothNames[0]]);
        $run = ($this->change)();
        $arabic = collect($run['plan']['rules'])->firstWhere('language', 'ar');
        expect($arabic)->toMatchArray(['replace' => '', 'enabled' => false, 'locked' => true])
            ->and($arabic['note_he'])->toBe('בערבית נמצאו 3 מופעים ב-3 טפסים. כדי לשנות גם אותם, כתבו כאן את הנוסח החדש בערבית.');

        // Written and saved: switchable, still off, and the person's own (no "proposed" note).
        $written = ($this->patchRow)($run['id'], ['id' => $arabic['id'], 'replace' => 'التأمين الوطني']);
        expect($written)->toMatchArray(['replace' => 'التأمين الوطني', 'enabled' => false, 'locked' => false, 'note_he' => null])
            ->and(collect(StudioPlan::executable(StudioRun::findOrFail($run['id'])->plan)['rules'])->firstWhere('language', 'ar'))->toBeNull();

        // Switched on: on, and sent.
        $on = ($this->patchRow)($run['id'], ['id' => $arabic['id'], 'enabled' => true]);
        expect($on)->toMatchArray(['enabled' => true, 'locked' => false])
            ->and(collect(StudioPlan::executable(StudioRun::findOrFail($run['id'])->plan)['rules'])->firstWhere('language', 'ar'))->toMatchArray(['replace' => 'التأمين الوطني']);
    });

    it('locks an Arabic row again, on any save and at the start, once the engine no longer writes Arabic', function () {
        config(['studio.plan.arabic_write_from' => '0.5.3.7']);
        Cache::put('studio:docs-engine-version', '0.5.3.7', now()->addMinutes(5));
        $sent = [];
        StudioFakes::engine(['apply' => function (Request $request) use (&$sent) {
            $sent[] = array_column((array) ($request['plan']['rules'] ?? []), 'language');

            return ['engine_version' => '0.5.3.6', 'changed' => false, 'ops' => [], 'qa' => ['grade' => 'green', 'checks' => [], 'reasons_he' => []], 'previews' => []];
        }]);
        $this->understood[] = ($this->rename)($this->bothNames);
        $run = ($this->change)();
        $arabic = collect($run['plan']['rules'])->firstWhere('language', 'ar');
        expect($arabic)->toMatchArray(['enabled' => true, 'locked' => false]);

        // The engine rolled back, the plan as it was made.
        Cache::put('studio:docs-engine-version', '0.5.3.6', now()->addMinutes(5));
        $started = $this->postJson(route('studio.runs.start', [$this->workspace, $run['id']]), ['plan_hash' => $run['plan_hash']])->assertStatus(202)->json('run');
        $rule = collect($started['plan']['rules'])->firstWhere('language', 'ar');
        expect($rule)->toMatchArray(['enabled' => false, 'locked' => true])
            ->and($rule['note_he'])->toBe('בערבית נמצאו 3 מופעים ב-3 טפסים. בשינוי הזה הם יישארו כמו שהם.')
            ->and($started['plan']['arabic_write'])->toBeFalse()
            ->and(StudioRun::findOrFail($run['id'])->approved_plan_hash)->toBe($started['plan_hash'])
            ->and($sent)->not->toBeEmpty()
            ->and(collect($sent)->flatten()->unique()->values()->all())->toBe(['he']);
    });

    it('turns a locked row back off however it is saved', function () {
        config(['studio.plan.arabic_write_from' => '0.5.3.7']);
        Cache::put('studio:docs-engine-version', '0.5.3.7', now()->addMinutes(5));
        $this->understood[] = ($this->rename)($this->bothNames);
        $run = ($this->change)();
        $arabic = collect($run['plan']['rules'])->firstWhere('language', 'ar');

        // Rolled back: a save that switches it on, or touches anything else, locks it.
        Cache::put('studio:docs-engine-version', '0.5.3.6', now()->addMinutes(5));
        expect(($this->patchRow)($run['id'], ['id' => $arabic['id'], 'enabled' => true]))->toMatchArray(['enabled' => false, 'locked' => true])
            ->and(collect(StudioPlan::executable(StudioRun::findOrFail($run['id'])->plan)['rules'])->firstWhere('language', 'ar'))->toBeNull();
    });

    it('keeps an Arabic row as it is through a save while the engine does not answer, and locks it once the engine answers older', function () {
        config(['studio.plan.arabic_write_from' => '0.5.3.7']);
        ($this->engineAt)('0.5.3.7');
        $this->understood[] = ($this->rename)($this->bothNames);
        $run = ($this->change)();
        $arabic = collect($run['plan']['rules'])->firstWhere('language', 'ar');
        expect($arabic)->toMatchArray(['enabled' => true, 'locked' => false]);

        // Redeploying, or too busy for its /healthz: what it writes is unknown, not "no Arabic".
        ($this->engineAt)(null);
        $saved = $this->patchJson(route('studio.runs.plan', [$this->workspace, $run['id']]), ['rules' => [['id' => $arabic['id'], 'replace' => 'التأمين الوطني العام']]])
            ->assertOk()->json('run');
        expect($saved['plan']['arabic_write'])->toBeTrue()
            ->and(collect($saved['plan']['rules'])->firstWhere('id', $arabic['id']))->toMatchArray(['enabled' => true, 'locked' => false, 'replace' => 'التأمين الوطني العام'])
            ->and(collect(StudioPlan::executable(StudioRun::findOrFail($run['id'])->plan)['rules'])->firstWhere('language', 'ar'))->toMatchArray(['replace' => 'التأمين الوطني العام'])
            ->and(StudioRun::findOrFail($run['id'])->scopedDocumentIds())->toHaveCount(4);

        // It answers, with a version before Arabic: the next save locks the row, as before.
        ($this->engineAt)('0.5.3.6');
        expect(($this->patchRow)($run['id'], ['id' => $arabic['id'], 'enabled' => true]))->toMatchArray(['enabled' => false, 'locked' => true])
            ->and(StudioRun::findOrFail($run['id'])->plan['arabic_write'])->toBeFalse()
            ->and(collect(StudioPlan::executable(StudioRun::findOrFail($run['id'])->plan)['rules'])->firstWhere('language', 'ar'))->toBeNull();
    });

    it('runs an Arabic row as it was approved when the engine does not answer at the start', function () {
        config(['studio.plan.arabic_write_from' => '0.5.3.7']);
        ($this->engineAt)('0.5.3.7');
        $sent = [];
        ($this->applied)($sent);
        $this->understood[] = ($this->rename)($this->bothNames);
        $run = ($this->change)();

        ($this->engineAt)(null);
        $started = $this->postJson(route('studio.runs.start', [$this->workspace, $run['id']]), ['plan_hash' => $run['plan_hash']])->assertStatus(202)->json('run');

        // Nothing dropped, nothing hashed again: the run is the plan that was approved.
        expect($started['plan_hash'])->toBe($run['plan_hash'])
            ->and(StudioRun::findOrFail($run['id'])->approved_plan_hash)->toBe($run['plan_hash'])
            ->and($started['plan']['arabic_write'])->toBeTrue()
            ->and(collect($started['plan']['rules'])->firstWhere('language', 'ar'))->toMatchArray(['enabled' => true, 'locked' => false])
            ->and(collect(StudioPlan::executable(StudioRun::findOrFail($run['id'])->plan)['rules'])->firstWhere('language', 'ar'))->toMatchArray([
                'find' => 'مؤسسة التأمين الوطني', 'replace' => 'التأمين الوطني', 'morphology' => 'ar_proclitics',
            ])
            ->and(collect($sent)->flatten()->unique()->values()->all())->toEqualCanonicalizing(['he', 'ar']);
    });

    it('runs, or leaves out, an Arabic row saved while the engine did not answer, as the version it answers with at the start says', function (string $version, bool $writes) {
        config(['studio.plan.arabic_write_from' => '0.5.3.7']);
        ($this->engineAt)('0.5.3.7');
        $sent = [];
        ($this->applied)($sent);
        $this->understood[] = ($this->rename)($this->bothNames);
        $run = ($this->change)();
        $arabic = collect($run['plan']['rules'])->firstWhere('language', 'ar');

        ($this->engineAt)(null);
        $saved = $this->patchJson(route('studio.runs.plan', [$this->workspace, $run['id']]), ['rules' => [['id' => $arabic['id'], 'replace' => 'التأمين الوطني العام']]])
            ->assertOk()->json('run');
        expect(collect($saved['plan']['rules'])->firstWhere('id', $arabic['id']))->toMatchArray(['enabled' => true, 'locked' => false]);

        ($this->engineAt)($version);
        $started = $this->postJson(route('studio.runs.start', [$this->workspace, $run['id']]), ['plan_hash' => $saved['plan_hash']])->assertStatus(202)->json('run');

        expect(collect($started['plan']['rules'])->firstWhere('id', $arabic['id']))->toMatchArray(['enabled' => $writes, 'locked' => ! $writes])
            ->and($started['plan']['arabic_write'])->toBe($writes)
            ->and($started['plan_hash'] === $saved['plan_hash'])->toBe($writes)
            ->and(StudioRun::findOrFail($run['id'])->approved_plan_hash)->toBe($started['plan_hash'])
            ->and(collect($sent)->flatten()->unique()->values()->all())->toEqualCanonicalizing($writes ? ['he', 'ar'] : ['he']);
    })->with([
        'an engine that writes Arabic' => ['0.5.3.7', true],
        'an engine before it' => ['0.5.3.6', false],
    ]);

    it('reads a plan made while the engine does not answer as one it does not write Arabic for, until a save once it answers', function (string $version, bool $writes) {
        config(['studio.plan.arabic_write_from' => '0.5.3.7']);
        ($this->engineAt)(null);
        $this->understood[] = ($this->rename)($this->bothNames);
        $run = ($this->change)();
        $arabic = collect($run['plan']['rules'])->firstWhere('language', 'ar');

        // Nothing known to keep: locked, as on an engine before Arabic, never sent on a guess.
        expect($run['plan']['arabic_write'])->toBeFalse()
            ->and($arabic)->toMatchArray([
                'enabled' => false, 'locked' => true, 'replace' => 'التأمين الوطني',
                'note_he' => 'בערבית נמצאו 3 מופעים ב-3 טפסים. בשינוי הזה הם יישארו כמו שהם.',
            ])
            ->and(collect(StudioPlan::executable($run['plan'])['rules'])->firstWhere('language', 'ar'))->toBeNull()
            ->and($run['scope']['document_count'])->toBe(2);

        // Saved while it still does not answer: as it was.
        expect(($this->patchRow)($run['id'], ['id' => $arabic['id'], 'enabled' => true]))->toMatchArray(['enabled' => false, 'locked' => true]);

        // It answers: a save of anything else makes the row switchable, off and its Arabic proposed for a check, or keeps it locked.
        ($this->engineAt)($version);
        $hebrew = collect($run['plan']['rules'])->firstWhere('language', 'he');
        $saved = collect($this->patchJson(route('studio.runs.plan', [$this->workspace, $run['id']]), ['rules' => [['id' => $hebrew['id'], 'exceptions' => ['חוק הביטוח הלאומי']]]])
            ->assertOk()->json('run.plan.rules'))->firstWhere('id', $arabic['id']);
        expect($saved)->toMatchArray(['enabled' => false, 'locked' => ! $writes, 'note_he' => $writes
            ? 'הנוסח החדש בערבית הוצע אוטומטית. כדאי לבדוק אותו לפני ההפעלה.'
            : 'בערבית נמצאו 3 מופעים ב-3 טפסים. בשינוי הזה הם יישארו כמו שהם.']);

        // Switched on: on and sent from the version that writes Arabic, still locked before it.
        expect(($this->patchRow)($run['id'], ['id' => $arabic['id'], 'enabled' => true]))->toMatchArray(['enabled' => $writes, 'locked' => ! $writes])
            ->and(StudioRun::findOrFail($run['id'])->plan['arabic_write'])->toBe($writes)
            ->and(collect(StudioPlan::executable(StudioRun::findOrFail($run['id'])->plan)['rules'])->contains('language', 'ar'))->toBe($writes)
            ->and(StudioRun::findOrFail($run['id'])->scopedDocumentIds())->toHaveCount($writes ? 4 : 2);
    })->with([
        'an engine that writes Arabic' => ['0.5.3.7', true],
        'an engine before it' => ['0.5.3.6', false],
    ]);

    it('gives the canonical rename its Arabic row from the workspace\'s own names, whatever the model said', function () {
        app(\App\Service\Studio\StudioProfile::class)->put($this->workspace, ['equivalents' => [
            ['he' => 'המוסד לביטוח לאומי', 'ar' => 'مؤسسة التأمين الوطني'],
            ['he' => 'הביטוח הלאומי', 'ar' => 'التأمين الوطني'],
        ]]);
        config(['studio.chat.remember_equivalents' => false]);
        // The model gives no Arabic at all.
        $this->understood[] = ($this->rename)([]);

        $turn = ($this->ask)('שנה את ״המוסד לביטוח לאומי״ ל״הביטוח הלאומי״');
        $run = $this->getJson(route('studio.runs.show', [$this->workspace, $turn['result']['run']['id']]))->assertOk()->json('run');
        $arabic = collect($run['plan']['rules'])->firstWhere('language', 'ar');

        expect($arabic)->toMatchArray([
            'find' => 'مؤسسة التأمين الوطني',
            'replace' => 'التأمين الوطني',
            'of_rule' => collect($run['plan']['rules'])->firstWhere('language', 'he')['id'],
            'counts' => ['occurrences' => 3, 'documents' => 3],
        ])
            ->and(StudioChatMessage::findOrFail($turn['id'])->trace['equivalents_profile'])->toContain('המוסד לביטוח לאומי');

        // And a question about the name is answered in both languages the same way.
        $this->understood[] = ($this->name)([]);
        $result = ($this->ask)('באילו טפסים כתוב המוסד לביטוח לאומי?')['result'];
        expect($result['by_language'])->toBe(['he' => 1, 'ar' => 2, 'both' => 1]);
    });

    it('gives no Arabic row where the selection prints none of the profile\'s Arabic', function () {
        app(\App\Service\Studio\StudioProfile::class)->put($this->workspace, ['equivalents' => [['he' => 'המוסד לביטוח לאומי', 'ar' => 'مؤسسة التأمين الوطني']]]);
        $this->understood[] = ($this->rename)([]);

        $turn = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'שנה את ״המוסד לביטוח לאומי״ ל״הביטוח הלאומי״', 'scope' => ['document_ids' => [$this->ids['he.pdf']]]])
            ->assertStatus(202)->json('turn.id');
        $runId = $this->getJson(route('studio.chat.turns.show', [$this->workspace, $turn]))->assertOk()->json('turn.result.run.id');

        expect(collect($this->getJson(route('studio.runs.show', [$this->workspace, $runId]))->json('run.plan.rules'))->pluck('language')->all())->toBe(['he']);
    });

    it('adds no Arabic row for a change the library does not print in Arabic', function () {
        $this->understood[] = ($this->rename)([['of' => 'המוסד לביטוח לאומי', 'language' => 'ar', 'phrase' => 'هيئة غير موجودة']]);
        $rules = ($this->change)()['plan']['rules'];

        expect(collect($rules)->pluck('language')->all())->toBe(['he']);
    });
});

/*
 * An answer's sentence edited (POST /query): a phrase the person changed or
 * added there (`arabic_for`) gets its Arabic as a first answer's would - the
 * profile's pair, what the library confirmed before, then, with the lookup
 * on, the forms' own Arabic - so it is not searched in Hebrew alone.
 */
describe('an edited phrase\'s Arabic', function () {
    beforeEach(function () {
        $this->edited = fn (array $query, array $for = []) => $this->postJson(route('studio.query', $this->workspace), ['query' => $query, 'arabic_for' => $for])->assertOk()->json();
        // A term's Arabic, without the count each is shown with.
        $this->arabicOf = fn (array $term) => array_map(fn (array $equivalent) => ['language' => $equivalent['language'], 'phrase' => $equivalent['phrase']], $term['equivalents'] ?? []);
        $this->asked = 0;
        StudioFakes::llm(function (ScriptedCompleter $call) {
            $this->asked++;

            return StudioFakes::isArabicLookup($call)
                ? ['names' => [['id' => 'n1', 'find_ar' => 'وزارة الصحة', 'new_text_ar' => null]]]
                : throw new RuntimeException('no model call but the lookup');
        });
    });

    it('gives a changed phrase the profile\'s Arabic, or what the library confirmed, with no model call', function () {
        StudioFakes::btlProfile($this->workspace);
        $query = StudioFakes::dsl(['all' => [StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np')]]);

        $plain = ($this->edited)($query);
        $edited = ($this->edited)($query, ['המוסד לביטוח לאומי']);

        expect($plain['query']['all'][0])->not->toHaveKey('equivalents')
            ->and(($this->arabicOf)($edited['query']['all'][0]))->toBe([['language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']])
            // The forms that say it only in Arabic are found too.
            ->and($edited['count'])->toBe($plain['count'] + 2)
            ->and($this->asked)->toBe(0);

        // What the library confirmed before, for a phrase under "not" too.
        Cache::put(\App\Service\Studio\StudioEquivalents::rememberedKey($this->workspace->id, 'משרד הבריאות', 'find'), [['language' => 'ar', 'phrase' => 'وزارة الصحة']], now()->addDay());
        $not = ($this->edited)(StudioFakes::dsl(['all' => [StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np'), ['not' => StudioFakes::phrase('משרד הבריאות', 'he_definite_np')]]]), ['משרד הבריאות']);
        expect(($this->arabicOf)(collect($not['query']['all'])->first(fn (array $condition) => isset($condition['not']))['not']))->toBe([['language' => 'ar', 'phrase' => 'وزارة الصحة']])
            ->and($this->asked)->toBe(0);
    });

    it('reads the Arabic of a phrase nothing gives off the forms, with the lookup on, and leaves it Hebrew with it off', function () {
        $query = StudioFakes::dsl(['all' => [StudioFakes::phrase('משרד הבריאות', 'he_definite_np')]]);

        $off = ($this->edited)($query, ['משרד הבריאות']);
        expect($off['query']['all'][0])->not->toHaveKey('equivalents')
            ->and($this->asked)->toBe(0);

        \App\Service\Studio\StudioArabicLookup::switchTo(true, 'test');
        $on = ($this->edited)($query, ['משרד הבריאות']);
        expect(($this->arabicOf)($on['query']['all'][0]))->toBe([['language' => 'ar', 'phrase' => 'وزارة الصحة']])
            ->and($this->asked)->toBe(1);
    });

    it('leaves a phrase that has its Arabic, and one the person did not change, as they are', function () {
        StudioFakes::btlProfile($this->workspace);
        \App\Service\Studio\StudioArabicLookup::switchTo(true, 'test');
        $given = StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np') + ['equivalents' => [['language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']]];

        $kept = ($this->edited)(StudioFakes::dsl(['all' => [$given, StudioFakes::phrase('משרד הבריאות', 'he_definite_np')]]), ['המוסד לביטוח לאומי']);

        expect(($this->arabicOf)($kept['query']['all'][0]))->toBe([['language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']])
            ->and($kept['query']['all'][1])->not->toHaveKey('equivalents')
            ->and($this->asked)->toBe(0);
    });
});

/*
 * The Arabic a model proposes for a name, or one remembered from before, is
 * never another name's (the API review, October 24): before it is a change's
 * Arabic row or remembered for later plans and answers, one that holds the
 * Arabic the workspace's profile gives another name is refused, and so is a
 * find's that the bilingual forms never print beside the name while more than
 * a slip of them print one without the other. Where the profile gives it, it
 * is the name's own. Enforced once switched (`studio:vet-equivalents`); until
 * then, the trace says what would be refused and nothing is.
 */
describe('another name\'s Arabic, as the model proposes it or as remembered', function () {
    beforeEach(function () {
        // The institute's header, its administration's name under it, the Arabic of both beside them.
        $header = "המוסד לביטוח לאומי\nמינהל הגמלאות\nمؤسسة التأمين الوطني\nإدارة المخصصات";
        StudioFakes::engine(['inspect' => function (Request $request) use ($header) {
            $text = (string) $request['filename'] === 'header.pdf' ? $header : ARABIC_DOCUMENTS[(string) $request['filename']];

            return StudioFakes::inspect(['text' => $text, 'text_excerpt' => $text]);
        }]);
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent('header.pdf', DocumentFixtures::pdf(13))],
            'paths' => ['כללי/header.pdf'],
        ], ['Accept' => 'application/json'])->assertSuccessful();
        // More forms, each with its text: their ids.
        $this->upload = function (array $texts, int $pages): array {
            StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect([
                'text' => $texts[(string) $request['filename']],
                'text_excerpt' => $texts[(string) $request['filename']],
            ])]);
            $ids = [];
            foreach (array_keys($texts) as $index => $name) {
                $ids[] = $this->post(route('studio.documents.store', $this->workspace), [
                    'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf($pages + $index))],
                    'paths' => ['כללי/' . $name],
                ], ['Accept' => 'application/json'])->assertSuccessful()->json('accepted.0.document.id');
            }

            return $ids;
        };
        // A third bilingual form with the institute's Arabic and no «משרד הבריאות»: with both.pdf and
        // the header, more than a slip of the text.
        $this->institute = fn () => ($this->upload)(['statement.pdf' => "המוסד לביטוח לאומי - הצהרת המבקש\nمؤسسة التأمين الوطني - تصريح مقدم الطلب"], 21);
        $this->renameOf = fn (string $find, string $new, array $equivalents) => StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase($find)],
            'ops' => [['op' => 'rename_entity', 'find' => [$find], 'new_text' => $new, 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
            'equivalents' => $equivalents,
        ]);
        // A change asked: its turn's trace, and its plan's Arabic rows.
        $this->changed = function (string $message): array {
            $turn = ($this->ask)($message);
            $rules = $this->getJson(route('studio.runs.show', [$this->workspace, $turn['result']['run']['id']]))->assertOk()->json('run.plan.rules');

            return [StudioChatMessage::findOrFail($turn['id'])->trace, collect($rules)->where('language', 'ar')->values()->all()];
        };
        $this->remembered = fn (string $phrase, string $role = 'find') => StudioEquivalents::remembered($this->workspace->id, $phrase, $role);
        $this->keptBefore = fn (string $phrase, string $arabic) => Cache::put(StudioEquivalents::rememberedKey($this->workspace->id, $phrase, 'find'), [['language' => 'ar', 'phrase' => $arabic]], now()->addDay());
        $this->claimed = ['reason' => 'claimed', 'name' => 'המוסד לביטוח לאומי'];
        // Enforced here; the default, and off, are below.
        StudioEquivalents::vetTo('enforce', 'test');
    });

    it('gives a name no Arabic row with the Arabic the profile gives another, printed beside it in one header, and never remembers it', function () {
        StudioFakes::btlProfile($this->workspace);
        $this->understood[] = ($this->renameOf)('מינהל הגמלאות', 'מינהל הקצבאות', [
            ['of' => 'מינהל הגמלאות', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني'],
        ]);

        [$trace, $arabic] = ($this->changed)('שנו את מינהל הגמלאות למינהל הקצבאות');

        expect($arabic)->toBe([])
            ->and($trace['equivalents_refused'])->toBe([['role' => 'find', 'of' => 'מינהל הגמלאות', 'phrase' => 'مؤسسة التأمين الوطني'] + $this->claimed])
            ->and($trace['equivalents_vetting'])->toBe('enforce')
            ->and(($this->remembered)('מינהל הגמלאות'))->toBe([]);
    });

    it('never proposes the Arabic the profile gives another name for a new name', function () {
        StudioFakes::btlProfile($this->workspace);
        $this->understood[] = ($this->renameOf)('מינהל הגמלאות', 'מינהל הקצבאות', [
            ['of' => 'מינהל הגמלאות', 'language' => 'ar', 'phrase' => 'إدارة المخصصات'],
            ['of' => 'מינהל הקצבאות', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني'],
        ]);

        [$trace, $arabic] = ($this->changed)('שנו את מינהל הגמלאות למינהל הקצבאות');

        // Its own Arabic, printed beside it: its row, with no new Arabic for the person to check.
        expect($arabic)->toHaveCount(1)
            ->and($arabic[0])->toMatchArray(['find' => 'إدارة المخصصات', 'replace' => '', 'enabled' => false])
            ->and($trace['equivalents_refused'])->toBe([['role' => 'new_text', 'of' => 'מינהל הקצבאות', 'phrase' => 'مؤسسة التأمين الوطني'] + $this->claimed])
            ->and(($this->remembered)('מינהל הקצבאות', 'new_text'))->toBe([])
            ->and(($this->remembered)('מינהל הגמלאות'))->toBe([['language' => 'ar', 'phrase' => 'إدارة المخصصات']]);
    });

    it('gives a name no Arabic row with an Arabic the bilingual forms never print beside it, and its row with the one they do', function () {
        ($this->institute)();
        // «مؤسسة التأمين الوطني» is printed, never in a form that says «משרד הבריאות».
        $this->understood[] = ($this->renameOf)('משרד הבריאות', 'משרד הבריאות והרווחה', [
            ['of' => 'משרד הבריאות', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني'],
        ]);
        [$trace, $arabic] = ($this->changed)('שנו את משרד הבריאות למשרד הבריאות והרווחה');
        // The bilingual forms: three print it without the name, one the name without it.
        expect($arabic)->toBe([])
            ->and($trace['equivalents_refused'])->toBe([[
                'role' => 'find', 'of' => 'משרד הבריאות', 'phrase' => 'مؤسسة التأمين الوطني', 'reason' => 'not_beside',
                'library' => ['together' => 0, 'apart' => 3, 'alone' => 1],
            ]])
            ->and(($this->remembered)('משרד הבריאות'))->toBe([]);

        $this->understood[] = ($this->renameOf)('משרד הבריאות', 'משרד הבריאות והרווחה', [
            ['of' => 'משרד הבריאות', 'language' => 'ar', 'phrase' => 'وزارة الصحة'],
            ['of' => 'משרד הבריאות והרווחה', 'language' => 'ar', 'phrase' => 'وزارة الصحة والرفاه'],
        ]);
        [$trace, $arabic] = ($this->changed)('שנו את משרד הבריאות למשרד הבריאות והרווחה');
        expect($arabic)->toHaveCount(1)
            ->and($arabic[0])->toMatchArray(['find' => 'وزارة الصحة', 'replace' => 'وزارة الصحة والرفاه', 'counts' => ['occurrences' => 1, 'documents' => 1]])
            ->and($trace)->not->toHaveKey('equivalents_refused')
            ->and(($this->remembered)('משרד הבריאות'))->toBe([['language' => 'ar', 'phrase' => 'وزارة الصحة']]);
    });

    it('looks for the name beside its Arabic in every form of the workspace, when the selection has none that prints both', function () {
        $this->understood[] = ($this->renameOf)('משרד הבריאות', 'משרד הבריאות והרווחה', [
            ['of' => 'משרד הבריאות', 'language' => 'ar', 'phrase' => 'وزارة الصحة'],
            ['of' => 'משרד הבריאות והרווחה', 'language' => 'ar', 'phrase' => 'وزارة الصحة والرفاه'],
        ]);
        // One form says the ministry in Hebrew alone, another in Arabic alone.
        $selected = ($this->upload)(['health-he.pdf' => 'יש לפנות אל משרד הבריאות.', 'health-ar.pdf' => 'تقدم الطلبات إلى وزارة الصحة.'], 15);

        // Asked of those two: the form that prints both is outside the selection, and still says whose it is.
        $id = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'שנו את משרד הבריאות למשרד הבריאות והרווחה', 'scope' => ['document_ids' => $selected]])
            ->assertStatus(202)->json('turn.id');
        $runId = $this->getJson(route('studio.chat.turns.show', [$this->workspace, $id]))->assertOk()->json('turn.result.run.id');
        $arabic = collect($this->getJson(route('studio.runs.show', [$this->workspace, $runId]))->assertOk()->json('run.plan.rules'))->where('language', 'ar')->values();

        expect($arabic->pluck('find')->all())->toBe(['وزارة الصحة'])
            ->and($arabic[0]['counts'])->toBe(['occurrences' => 1, 'documents' => 1])
            ->and(StudioChatMessage::findOrFail($id)->trace)->not->toHaveKey('equivalents_refused');
    });

    it('keeps the Arabic of a name where no bilingual form, or too few, can tell: forms of one language, a word of the other in one', function () {
        ($this->upload)([
            'grant-he.pdf' => 'בקשה למענק לידה.',
            // An Arabic form with the form's Hebrew code under it (the API review): Arabic all the same.
            'grant-ar.pdf' => 'طلب منحة الولادة للأم العاملة. בל/360',
            // One bilingual form that says the grant in Hebrew, never in these words in Arabic: a slip of the text.
            'grant-both.pdf' => "מענק לידה - הסבר\nشرح عن المنحة للأمهات",
        ], 19);
        $this->understood[] = ($this->renameOf)('מענק לידה', 'מענק הולדה', [
            ['of' => 'מענק לידה', 'language' => 'ar', 'phrase' => 'منحة الولادة'],
        ]);

        [$trace, $arabic] = ($this->changed)('שנו את מענק לידה למענק הולדה');

        expect(array_column($arabic, 'find'))->toBe(['منحة الولادة'])
            ->and($trace)->not->toHaveKey('equivalents_refused')
            ->and(($this->remembered)('מענק לידה'))->toBe([['language' => 'ar', 'phrase' => 'منحة الولادة']]);
    });

    it('never remembers, from a question, an Arabic that is another name\'s, for a later change to take', function () {
        StudioFakes::btlProfile($this->workspace);
        $this->understood[] = StudioFakes::understood('question', [
            'query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('מינהל הגמלאות')]]),
            'equivalents' => [['of' => 'מינהל הגמלאות', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']],
        ]);
        $asked = ($this->ask)('באילו טפסים מוזכר מינהל הגמלאות?');
        expect(StudioChatMessage::findOrFail($asked['id'])->trace['equivalents_refused'])->toBe([['role' => 'find', 'of' => 'מינהל הגמלאות', 'phrase' => 'مؤسسة التأمين الوطني'] + $this->claimed])
            ->and(($this->remembered)('מינהל הגמלאות'))->toBe([]);

        // Its change, the model giving no Arabic this time: none from memory either.
        $this->understood[] = ($this->renameOf)('מינהל הגמלאות', 'מינהל הקצבאות', []);
        [$trace, $arabic] = ($this->changed)('שנו את מינהל הגמלאות למינהל הקצבאות');
        expect($arabic)->toBe([])
            ->and($trace)->not->toHaveKey('equivalents_remembered');
    });

    it('never gives out a pair kept before that holds the Arabic the profile gives another name, whoever reads it, and forgets it', function () {
        StudioFakes::btlProfile($this->workspace);
        ($this->keptBefore)('מינהל הגמלאות', 'مؤسسة التأمين الوطني');
        $plan = ['rules' => [['type' => 'rename_entity', 'language' => 'he', 'find' => 'מינהל הגמלאות', 'replace' => 'מינהל הקצבאות']]];

        // Read as the request path reads it: not given, and forgotten.
        expect(StudioEquivalents::forPlan($this->workspace->id, $plan))->toBe([])
            ->and(Cache::get(StudioEquivalents::rememberedKey($this->workspace->id, 'מינהל הגמלאות', 'find')))->toBeNull();

        ($this->keptBefore)('מינהל הגמלאות', 'مؤسسة التأمين الوطني');
        $this->understood[] = ($this->renameOf)('מינהל הגמלאות', 'מינהל הקצבאות', []);
        [$trace, $arabic] = ($this->changed)('שנו את מינהל הגמלאות למינהל הקצבאות');
        expect($arabic)->toBe([])
            ->and($trace)->not->toHaveKey('equivalents_remembered');

        // Not enforced, read as before.
        StudioEquivalents::vetTo('trace', 'test');
        ($this->keptBefore)('מינהל הגמלאות', 'مؤسسة التأمين الوطني');
        expect(StudioEquivalents::forPlan($this->workspace->id, $plan))->toHaveCount(1);
    });

    it('forgets a pair kept before that the bilingual forms never print beside its name, once it is refused', function () {
        ($this->institute)();
        ($this->keptBefore)('משרד הבריאות', 'مؤسسة التأمين الوطني');
        $this->understood[] = ($this->renameOf)('משרד הבריאות', 'משרד הבריאות והרווחה', []);

        [$trace, $arabic] = ($this->changed)('שנו את משרד הבריאות למשרד הבריאות והרווחה');

        expect($arabic)->toBe([])
            ->and($trace['equivalents_remembered'])->toBe(['משרד הבריאות'])
            ->and($trace['equivalents_refused'][0])->toMatchArray(['of' => 'משרד הבריאות', 'reason' => 'not_beside'])
            ->and(Cache::get(StudioEquivalents::rememberedKey($this->workspace->id, 'משרד הבריאות', 'find')))->toBeNull();
    });

    it('forgets every pair kept while nothing was refused, once it is switched to enforcing, whoever reads it', function () {
        \App\Models\Setting::forget(\App\Enums\SettingsKey::STUDIO_VET_EQUIVALENTS);
        // Kept while it was only said: the institute's Arabic, as the ministry's.
        ($this->keptBefore)('משרד הבריאות', 'مؤسسة التأمين الوطني');
        $plan = ['rules' => [['type' => 'rename_entity', 'language' => 'he', 'find' => 'משרד הבריאות', 'replace' => 'משרד הבריאות והרווחה']]];
        expect(StudioEquivalents::forPlan($this->workspace->id, $plan))->toHaveCount(1);

        StudioEquivalents::vetTo('enforce', 'test');
        expect(StudioEquivalents::forPlan($this->workspace->id, $plan))->toBe([])
            ->and(($this->remembered)('משרד הבריאות'))->toBe([]);

        // Kept from then on, and still read once it is only said again.
        StudioEquivalents::remember($this->workspace->id, 'משרד הבריאות', 'find', [['language' => 'ar', 'phrase' => 'وزارة الصحة']]);
        StudioEquivalents::vetTo('trace', 'test');
        expect(($this->remembered)('משרד הבריאות'))->toBe([['language' => 'ar', 'phrase' => 'وزارة الصحة']]);
    });

    it('starts a new key only on the switch into enforcing, and a turn keeps the switch it began with', function () {
        $key = fn () => StudioEquivalents::rememberedKey($this->workspace->id, 'משרד הבריאות', 'find');
        StudioEquivalents::remember($this->workspace->id, 'משרד הבריאות', 'find', [['language' => 'ar', 'phrase' => 'وزارة الصحة']]);

        // Enforced again while enforced: nothing kept is forgotten.
        StudioEquivalents::vetTo('enforce', 'test');
        expect($key())->toContain(':v1:')
            ->and(($this->remembered)('משרד הבריאות'))->toBe([['language' => 'ar', 'phrase' => 'وزارة الصحة']]);

        // Switched while a turn runs: the turn vets and keeps as it began.
        StudioEquivalents::pinned(function () use ($key) {
            StudioEquivalents::vetTo('trace', 'test');
            StudioEquivalents::vetTo('enforce', 'test');
            expect(StudioEquivalents::vetting())->toBe('enforce')
                ->and($key())->toContain(':v1:');
        });
        expect($key())->toContain(':v2:')
            ->and(($this->remembered)('משרד הבריאות'))->toBe([]);
    });

    it('reads and keeps no pair when the switch cannot be read', function () {
        StudioEquivalents::remember($this->workspace->id, 'משרד הבריאות', 'find', [['language' => 'ar', 'phrase' => 'وزارة الصحة']]);
        \Illuminate\Support\Facades\Schema::rename('settings', 'settings_away');

        StudioEquivalents::remember($this->workspace->id, 'משרד הבריאות', 'find', [['language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']]);
        expect(StudioEquivalents::rememberedKey($this->workspace->id, 'משרד הבריאות', 'find'))->toBeNull()
            ->and(($this->remembered)('משרד הבריאות'))->toBe([]);
        // Nor is it switched over a count it cannot read; its status says so.
        expect(fn () => StudioEquivalents::vetTo('enforce', 'test'))->toThrow(RuntimeException::class, 'The vetting switch cannot be read; it was not switched.');
        expect(Artisan::call('studio:vet-equivalents', ['--enforce' => true]))->toBe(1);
        Artisan::call('studio:vet-equivalents', ['--status' => true]);
        expect(Artisan::output())->toContain('vetting: the switch cannot be read - vetted as by default (trace)')
            ->toContain('kept pairs: the switch cannot be read, so none is read or kept');

        \Illuminate\Support\Facades\Schema::rename('settings_away', 'settings');
        expect(($this->remembered)('משרד הבריאות'))->toBe([['language' => 'ar', 'phrase' => 'وزارة الصحة']]);
    });

    it('keeps the profile\'s own pair as it is, and the institute\'s row with it', function () {
        StudioFakes::btlProfile($this->workspace);
        $this->understood[] = ($this->renameOf)('המוסד לביטוח לאומי', 'הביטוח הלאומי', []);

        [$trace, $arabic] = ($this->changed)('שנו את המוסד לביטוח לאומי להביטוח הלאומי');

        expect(array_map(fn (array $row) => [$row['find'], $row['replace']], $arabic))->toBe([['مؤسسة التأمين الوطني', 'التأمين الوطني']])
            ->and($trace)->not->toHaveKey('equivalents_refused');
    });

    it('only says what it would refuse until it is enforced, and does nothing switched off', function () {
        StudioFakes::btlProfile($this->workspace);
        \App\Models\Setting::forget(\App\Enums\SettingsKey::STUDIO_VET_EQUIVALENTS);
        $wrong = fn () => ($this->renameOf)('מינהל הגמלאות', 'מינהל הקצבאות', [['of' => 'מינהל הגמלאות', 'language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']]);

        // The default: the row and what is kept as before, the trace saying what enforcing would refuse.
        $this->understood[] = $wrong();
        [$trace, $arabic] = ($this->changed)('שנו את מינהל הגמלאות למינהל הקצבאות');
        expect(StudioEquivalents::vetting())->toBe('trace')
            ->and(array_column($arabic, 'find'))->toBe(['مؤسسة التأمين الوطني'])
            ->and($trace['equivalents_refused'])->toBe([['role' => 'find', 'of' => 'מינהל הגמלאות', 'phrase' => 'مؤسسة التأمين الوطني'] + $this->claimed])
            ->and($trace['equivalents_vetting'])->toBe('trace')
            ->and(($this->remembered)('מינהל הגמלאות'))->toBe([['language' => 'ar', 'phrase' => 'مؤسسة التأمين الوطني']]);

        // Off: not vetted at all.
        StudioEquivalents::vetTo('off', 'test');
        Cache::flush();
        $this->understood[] = $wrong();
        [$trace, $arabic] = ($this->changed)('שנו את מינהל הגמלאות למינהל הקצבאות');
        expect(array_column($arabic, 'find'))->toBe(['مؤسسة التأمين الوطني'])
            ->and($trace)->not->toHaveKey('equivalents_refused')
            ->and($trace)->not->toHaveKey('equivalents_vetting');
    });

    it('is switched without a deploy, and tries pairs in a library as a change of the whole library would vet them', function () {
        ($this->institute)();
        \App\Models\Setting::forget(\App\Enums\SettingsKey::STUDIO_VET_EQUIVALENTS);

        Artisan::call('studio:vet-equivalents', ['--status' => true]);
        expect(Artisan::output())->toContain('vetting: trace (never switched: the default)')
            ->toContain('kept pairs: as they always were (never switched into enforcing)');
        Artisan::call('studio:vet-equivalents', ['--enforce' => true]);
        expect(Artisan::output())->toContain('vetting: enforce (since ')
            ->toContain('kept pairs: v1, kept since switching into enforcing for the first time')
            ->and(StudioEquivalents::vetting())->toBe('enforce');
        expect(Artisan::call('studio:vet-equivalents', ['--off' => true, '--trace' => true]))->toBe(1);

        // The forms alone, with no profile.
        Artisan::call('studio:vet-equivalents', ['--try' => $this->workspace->id, '--pair' => [
            'משרד הבריאות=>مؤسسة التأمين الوطني',
            'משרד הבריאות=>إدارة المخصصات',
            'משרד הבריאות=>وزارة الصحة',
            'מענק לידה=>منحة الولادة',
        ]]);
        expect(Artisan::output())->toContain('nothing is kept, the vetting stays enforce')
            ->toContain('משרד הבריאות → مؤسسة التأمين الوطني: refused - never printed beside it (the bilingual forms: 0 together, the Arabic without the name in 3, the name without it in 1)')
            ->toContain('משרד הבריאות → إدارة المخصصات: stands - never printed beside it, in too few bilingual forms to tell (the bilingual forms: 0 together, the Arabic without the name in 1, the name without it in 1)')
            ->toContain('משרד הבריאות → وزارة الصحة: stands - printed beside it in 1 form (the bilingual forms: 1 together')
            ->toContain('מענק לידה → منحة الولادة: dropped - no form prints it');

        // With BTL's profile.
        StudioFakes::btlProfile($this->workspace);
        Artisan::call('studio:vet-equivalents', ['--try' => $this->workspace->id, '--json' => true, '--pair' => [
            'המוסד לביטוח לאומי=>مؤسسة التأمين الوطني',
            'מינהל הגמלאות=>مؤسسة التأمين الوطني',
            'מינהל הגמלאות=>إدارة المخصصات',
        ]]);
        $rows = collect(json_decode(Artisan::output(), true)['pairs'])->map(fn (array $row) => [$row['hebrew'] . ' → ' . $row['arabic'], $row['verdict'], $row['why']])->all();
        expect($rows)->toBe([
            ['המוסד לביטוח לאומי → مؤسسة التأمين الوطني', 'stands', 'profile'],
            ['מינהל הגמלאות → مؤسسة التأمين الوطني', 'refused', 'claimed'],
            ['מינהל הגמלאות → إدارة المخصصات', 'stands', 'beside'],
        ]);
    });
});
