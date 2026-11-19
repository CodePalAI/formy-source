<?php

use App\Models\Studio\StudioRun;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/**
 * "הסירו את 'בפקס' מהוראות המשלוח" (the demo's DEMO3): the item comes out of
 * every list it is in, however the forms space or wrap the comma, and out of
 * nothing else. The other sentences it is in are reported, not edited: taken
 * out of "בפקס למספר 02-…", it would send the form to a number.
 */
const LIST_TEXTS = [
    'a.pdf' => 'את הטופס יש לשלוח בדואר, בפקס או בתיבת השירות של הסניף.',
    'b.pdf' => 'את הטופס יש לשלוח בדואר ,בפקס או בתיבת השירות של הסניף.',
    'c.pdf' => 'את הטופס יש לשלוח בדואר , בפקס או בתיבת השירות.',
    'd.pdf' => 'את הטופס יש לשלוח בדואר,בפקס או בתיבת השירות.',
    'e.pdf' => "את הטופס יש לשלוח בדואר,\nבפקס או בתיבת השירות.",
    'f.pdf' => 'את הטופס יש לשלוח בדואר או בפקס או להניח בתיבת השירות.',
    'g.pdf' => 'את הטופס יש לשלוח בדואר או בפקס, או במסירה ידנית.',
    'l.pdf' => 'ניתן לשלוח את הטופס בדואר או בפקס.',
    'h.pdf' => 'ניתן לשלוח את הטופס בפקס למספר 02-6709999.',
    'i.pdf' => 'שליחת הטפסים הממולאים בדואר ולא בפקס.',
    'k.pdf' => 'את הטופס יש לשלוח בדו ר, בפקס או בתיבת השירות.',
    'm.pdf' => 'טופס בקשה בלי פקס בכלל.',
];

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    $this->texts = LIST_TEXTS;
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect([
        'text' => $this->texts[(string) $request['filename']],
        'text_excerpt' => $this->texts[(string) $request['filename']],
    ])]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $this->ids = [];
    $pages = 0;
    foreach (array_keys(LIST_TEXTS) as $name) {
        $this->ids[$name] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    }

    $this->understood = [];
    $this->compiled = [];
    $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => StudioFakes::isCompileChange($call)
        ? (array_shift($this->compiled) ?? throw new RuntimeException('no scripted compile'))
        : (array_shift($this->understood) ?? throw new RuntimeException('no scripted understanding')));
});

function removalTurn(string $message, array $extra = []): array
{
    $response = test()->postJson(route('studio.chat.store', test()->workspace), ['message' => $message] + $extra)->assertStatus(202);

    return test()->getJson(route('studio.chat.turns.show', [test()->workspace, $response->json('turn.id')]))->assertOk()->json('turn');
}

function namesOf(array $ids): array
{
    return collect($ids)->map(fn (string $id) => array_search($id, test()->ids, true))->sort()->values()->all();
}

it('takes an item out of every list it is in, however the comma is spaced or wrapped, and out of nothing else', function () {
    // The model said "span"; the request says "out of the sending instructions".
    $this->understood[] = StudioFakes::understood('change', [
        'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בפקס')],
        'ops' => [['op' => 'delete_text', 'find' => ['בפקס'], 'new_text' => null, 'scope' => 'span']],
        'scope' => ['target' => 'library', 'query' => null],
    ]);

    $turn = removalTurn('הסירו את "בפקס" מהוראות המשלוח');
    $run = StudioRun::find($turn['result']['run']['id']);
    $pairs = collect($run->plan['rules'])->flatMap(fn (array $rule) => $rule['pairs'] ?? []);

    expect(collect($run->plan['rules'])->pluck('type')->unique()->all())->toBe(['replace_text'])
        // Code built the rules, and read the request itself: no model call, the same answer every time.
        ->and($this->calls)->toHaveCount(0)
        ->and($pairs->mapWithKeys(fn (array $pair) => [$pair['find'] => $pair['replace']])->all())->toBe(['בדואר, בפקס או' => 'בדואר או', 'בדואר או בפקס' => 'בדואר'])
        // Every spacing of the comma, the wrapped line, and the lists with "או" twice.
        ->and(namesOf($run->scopedDocumentIds()))->toBe(['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf', 'e.pdf', 'f.pdf', 'g.pdf', 'l.pdf']);

    // The other sentences: said, with the forms, never edited.
    $report = collect($run->plan['unsupported'])->firstWhere('text_he', '"בפקס" במשפטים אחרים');
    expect($report['reason_he'])->toStartWith('בעוד 3 טפסים "בפקס" מופיע במשפט אחר (לדוגמה: "…')
        ->and($report['reason_he'])->toEndWith('לא נשנה אותם אוטומטית.')
        ->and(namesOf($report['document_ids']))->toBe(['h.pdf', 'i.pdf', 'k.pdf'])
        ->and($run->plan['summary_he'])->toEndWith(trans('studio.plan.summary.unsupported_note', [], 'he'));
});

it('takes an item out of a list it sits in the middle of, between two joined by "או", where no list ends with it', function () {
    // As the production library prints it: no form ends a list with the item, 26 have it in the middle.
    $only = [test()->ids['a.pdf'], test()->ids['b.pdf'], test()->ids['f.pdf'], test()->ids['h.pdf']];
    $f2 = $this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('f.pdf', DocumentFixtures::pdf(41))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    $this->understood[] = StudioFakes::understood('change', [
        'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בפקס')],
        'ops' => [['op' => 'delete_text', 'find' => ['בפקס'], 'new_text' => null, 'scope' => 'span']],
        'scope' => ['target' => 'query', 'query' => StudioFakes::dsl()],
    ]);

    $turn = removalTurn('הסירו את "בפקס" מהוראות המשלוח', ['scope' => ['document_ids' => [...$only, $f2]]]);
    $run = StudioRun::find($turn['result']['run']['id']);
    $pairs = collect($run->plan['rules'])->flatMap(fn (array $rule) => $rule['pairs'] ?? [])->mapWithKeys(fn (array $pair) => [$pair['find'] => $pair['replace']])->all();

    expect($pairs)->toMatchArray(['בדואר או בפקס' => 'בדואר'])
        ->and($run->scopedDocumentIds())->toContain(test()->ids['f.pdf'], $f2)
        ->and(collect($run->plan['unsupported'])->firstWhere('text_he', '"בפקס" במשפטים אחרים')['document_ids'] ?? [])->toBe([test()->ids['h.pdf']]);
});

it('never deletes a word where a number or an address that needs it follows, and says where', function () {
    $this->understood[] = StudioFakes::understood('change', [
        'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בפקס')],
        'ops' => [['op' => 'delete_text', 'find' => ['בפקס'], 'new_text' => null, 'scope' => 'span']],
        'scope' => ['target' => 'query', 'query' => StudioFakes::dsl()],
    ]);
    $this->compiled[] = StudioFakes::compiled([['type' => 'delete_text', 'find_ids' => ['p1'], 'exception_ids' => [], 'new_text' => null, 'scope' => 'span', 'skip_if_present' => null]]);

    $turn = removalTurn('תמחקו את המילה "בפקס" בכל מקום', ['scope' => ['document_ids' => [test()->ids['h.pdf'], test()->ids['i.pdf']]]]);
    $run = StudioRun::find($turn['result']['run']['id']);
    $rule = $run->plan['rules'][0];
    $kept = collect($run->plan['unsupported'])->firstWhere('text_he', '"בפקס" לפני מספר או כתובת');

    expect($rule)->toMatchArray(['type' => 'delete_text', 'find' => 'בפקס'])
        ->and($rule['exceptions'])->toContain('בפקס למספר')
        // Counted as the engine will apply it: the sentence with the number is kept.
        ->and($rule['counts'])->toEqual(['occurrences' => 1, 'documents' => 1])
        ->and($kept['reason_he'])->toStartWith('בטופס אחד אחרי "בפקס" מופיע מספר או כתובת ששייכים לו')
        ->and(namesOf($kept['document_ids']))->toBe(['h.pdf']);
});

/*
 * A's re-sweep (October 23): on a bilingual form (T580) the Hebrew line lost
 * "בפקס" and the Arabic line under it still said "فاكس", and the plan said
 * nothing of it (R4 #1: a change covers both languages, or says it does
 * not). A removal changes the Hebrew only: where the forms still print it
 * in Arabic, that is said, with the forms, and the Arabic is left as it is.
 */
describe('what a removal leaves in the forms\' Arabic', function () {
    beforeEach(function () {
        $this->upload = function (array $texts): void {
            foreach ($texts as $name => $text) {
                $this->texts[$name] = $text;
                $this->ids[$name] = $this->post(route('studio.documents.store', $this->workspace), [
                    'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(60 + count($this->ids)))],
                ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
            }
        };
        $this->only = fn (string ...$names) => array_map(fn (string $name) => $this->ids[$name], $names);
        $this->arabicRows = fn (array $turn) => collect(StudioRun::find($turn['result']['run']['id'])->plan['unsupported'])
            ->filter(fn (array $row) => str_ends_with($row['text_he'], 'בערבית'))->values();
    });

    it('says how many forms still mention fax in their Arabic when sending by fax comes out of the Hebrew, and changes no Arabic', function () {
        ($this->upload)([
            't580.pdf' => "את הטופס יש לשלוח בדואר, בפקס או בתיבת השירות של הסניף.\nيجب إرسال النموذج بالبريد، بالفاكس أو إلى صندوق الخدمة في الفرع.",
            // Arabic alone, in presentation forms, as 53 of BTL's Arabic PDFs store it.
            't581.pdf' => "يمكن إرسال النموذج \u{FE91}\u{FE8E}\u{FEDF}\u{FED4}\u{FE8E}\u{FEDB}\u{FEB2} أيضا.",
            // Fax said another way in its Arabic: a mention all the same.
            't582.pdf' => "את הטופס יש לשלוח בדואר, בפקס או בתיבת השירות.\nرقم الفاكس: 02-6709999",
            // Arabic with no fax in it.
            't584.pdf' => 'يجب إرسال النموذج بالبريد.',
        ]);

        $turn = removalTurn('הסירו את "בפקס" מהוראות המשלוח', ['scope' => ['document_ids' => ($this->only)('a.pdf', 'b.pdf', 't580.pdf', 't581.pdf', 't582.pdf', 't584.pdf')]]);
        $run = StudioRun::find($turn['result']['run']['id']);
        $rows = ($this->arabicRows)($turn);

        expect($rows)->toHaveCount(1)
            ->and($rows[0]['text_he'])->toBe('"فاكس" בערבית')
            ->and($rows[0]['reason_he'])->toStartWith('ב-3 טפסים "فاكس" מופיע בטקסט בערבית (לדוגמה: "…')
            ->and($rows[0]['reason_he'])->toEndWith('השינוי הוא בעברית בלבד, ולכן לא נשנה אותם אוטומטית.')
            ->and($rows[0]['alternative_he'])->toBeNull()
            ->and(namesOf($rows[0]['document_ids']))->toBe(['t580.pdf', 't581.pdf', 't582.pdf'])
            // The Hebrew change is as it was, by code, and no Arabic is changed.
            ->and(namesOf($run->scopedDocumentIds()))->toBe(['a.pdf', 'b.pdf', 't580.pdf', 't582.pdf'])
            ->and(collect($run->plan['rules'])->pluck('type')->unique()->all())->toBe(['replace_text'])
            ->and(collect($run->plan['rules'])->where('language', 'ar')->all())->toBe([])
            ->and($this->calls)->toHaveCount(0);

        // One form, its example as it is printed: the letters, not their presentation forms.
        $turn = removalTurn('הסירו את "בפקס" מהוראות המשלוח', ['scope' => ['document_ids' => ($this->only)('a.pdf', 'b.pdf', 't581.pdf')]]);
        expect(($this->arabicRows)($turn)[0]['reason_he'])->toBe('בטופס אחד "فاكس" מופיע בטקסט בערבית (לדוגמה: "…يمكن إرسال النموذج بالفاكس أيضا.…"). השינוי הוא בעברית בלבד, ולכן לא נשנה אותו אוטומטית.');

        // Forms whose Arabic says no fax: nothing to say.
        $turn = removalTurn('הסירו את "בפקס" מהוראות המשלוח', ['scope' => ['document_ids' => ($this->only)('a.pdf', 'b.pdf', 't584.pdf')]]);
        expect(($this->arabicRows)($turn)->all())->toBe([]);
    });

    // The gallery (October 23): t92655 and t92201 graded green with «…أو الفاكس…» under the Hebrew the run changed.
    it('keeps a form whose Arabic still mentions fax for review after the run, never green', function () {
        ($this->upload)([
            't580.pdf' => "את הטופס יש לשלוח בדואר, בפקס או בתיבת השירות של הסניף.\nيجب إرسال النموذج بالبريد أو الفاكس أو إلى صندوق الخدمة في الفرع.",
            't585.pdf' => "את הטופס יש לשלוח בדואר, בפקס או בתיבת השירות.\nيجب إرسال النموذج بالبريد أو إلى صندوق الخدمة.",
        ]);
        StudioFakes::engine(['apply' => fn () => [
            'engine_version' => '0.5.3.11', 'changed' => true, 'ops' => [], 'previews' => [],
            'qa' => ['grade' => 'green', 'checks' => [], 'reasons_he' => [], 'reason_codes' => []],
            'output_b64' => base64_encode('%PDF-1.7 edited'), 'output_format' => 'pdf',
        ]]);

        $turn = removalTurn('הסירו את "בפקס" מהוראות המשלוח', ['scope' => ['document_ids' => ($this->only)('a.pdf', 't580.pdf', 't585.pdf')]]);
        $runId = $turn['result']['run']['id'];
        $this->postJson(route('studio.runs.start', [$this->workspace, $runId]), ['answers' => []])->assertSuccessful();
        $items = \App\Models\Studio\StudioRunItem::query()->where('run_id', $runId)->where('is_preview', false)->get()
            ->keyBy(fn ($item) => array_search($item->document_id, $this->ids, true));

        expect($items->keys()->sort()->values()->all())->toBe(['a.pdf', 't580.pdf', 't585.pdf'])
            // Its Hebrew lost "בפקס", its Arabic still says "الفاكس": the languages disagree.
            ->and($items['t580.pdf']->grade)->toBe('yellow')
            ->and($items['t580.pdf']->status)->toBe('yellow')
            ->and($items['t580.pdf']->qa['reasons_he'])->toContain('בנוסח בערבית עדיין מופיע "فاكس", כי השינוי היה בעברית בלבד.')
            ->and($items['t580.pdf']->qa['reason_codes'])->toContain('review_needed')
            // Its Arabic says no fax; and Hebrew alone: green as the engine graded them.
            ->and($items['t585.pdf']->grade)->toBe('green')
            ->and($items['a.pdf']->grade)->toBe('green');
    });

    it('says it of any word a deletion takes out, by the Arabic the reading gives it', function () {
        ($this->upload)([
            'n1.pdf' => "טופס דחוף לטיפול.\nنموذج عاجل للمعالجة.",
            'n2.pdf' => 'בקשה דחוף להחזר.',
        ]);
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('דחוף')],
            'ops' => [['op' => 'delete_text', 'find' => ['דחוף'], 'new_text' => null, 'scope' => 'span']],
            'scope' => ['target' => 'query', 'query' => StudioFakes::dsl()],
            'equivalents' => [['of' => 'דחוף', 'language' => 'ar', 'phrase' => 'عاجل']],
        ]);
        $this->compiled[] = StudioFakes::compiled([['type' => 'delete_text', 'find_ids' => ['p1'], 'exception_ids' => [], 'new_text' => null, 'scope' => 'span', 'skip_if_present' => null]]);

        $turn = removalTurn('תמחקו את המילה "דחוף" בכל מקום', ['scope' => ['document_ids' => ($this->only)('n1.pdf', 'n2.pdf')]]);
        $run = StudioRun::find($turn['result']['run']['id']);
        $rows = ($this->arabicRows)($turn);

        expect($run->plan['rules'])->toHaveCount(1)
            ->and($run->plan['rules'][0])->toMatchArray(['type' => 'delete_text', 'find' => 'דחוף'])
            ->and($rows)->toHaveCount(1)
            ->and($rows[0]['text_he'])->toBe('"عاجل" בערבית')
            ->and($rows[0]['reason_he'])->toStartWith('בטופס אחד "عاجل" מופיע בטקסט בערבית (לדוגמה: "…')
            ->and(namesOf($rows[0]['document_ids']))->toBe(['n1.pdf']);
    });

    it('takes an item\'s Arabic from what the library said before too, where code reads the request', function () {
        ($this->upload)([
            'p1.pdf' => "את הטופס יש לשלוח בפקס, בדואר או בתיבת השירות.\nيرسل النموذج بالبريد أو إلى صندوق الخدمة.",
            'p2.pdf' => 'את הטופס יש לשלוח בפקס, בדואר או בתיבת השירות.',
        ]);
        \App\Service\Studio\StudioEquivalents::remember($this->workspace->id, 'בדואר', 'find', [['language' => 'ar', 'phrase' => 'بالبريد']]);

        $turn = removalTurn('הסירו את "בדואר" מהוראות המשלוח', ['scope' => ['document_ids' => ($this->only)('p1.pdf', 'p2.pdf')]]);
        $rows = ($this->arabicRows)($turn);

        expect($this->calls)->toHaveCount(0)
            ->and(collect(StudioRun::find($turn['result']['run']['id'])->plan['rules'])->flatMap(fn (array $rule) => $rule['pairs'] ?? [])->pluck('replace', 'find')->all())->toBe(['בפקס, בדואר או' => 'בפקס או'])
            ->and($rows)->toHaveCount(1)
            ->and($rows[0]['text_he'])->toBe('"بالبريد" בערבית')
            ->and(namesOf($rows[0]['document_ids']))->toBe(['p1.pdf']);
    });

    // The API re-review (October 23): with the Arabic lookup on, a list's pair ("בדואר, בפקס או" →
    // "בדואר או") was looked up too, and could come back as an Arabic row taking fax out of the Arabic,
    // under the plan's own row saying its Arabic is never changed.
    it('never looks up the Arabic of what a removal takes out, with the lookup on', function () {
        \App\Service\Studio\StudioArabicLookup::switchTo(true, 'test');
        ($this->upload)([
            't580.pdf' => "את הטופס יש לשלוח בדואר, בפקס או בתיבת השירות של הסניף.\nيجب إرسال النموذج بالبريد، بالفاكس أو إلى صندوق الخدمة في الفرع.",
            't585.pdf' => "את הטופס יש לשלוח בדואר, בפקס או בתיבת השירות.\nيجب إرسال النموذج بالبريد أو بالفاكس أو إلى صندوق الخدمة.",
        ]);

        $turn = removalTurn('הסירו את "בפקס" מהוראות המשלוח', ['scope' => ['document_ids' => ($this->only)('a.pdf', 't580.pdf', 't585.pdf')]]);
        $run = StudioRun::find($turn['result']['run']['id']);

        expect($this->calls)->toHaveCount(0)
            ->and(collect($run->plan['rules'])->where('language', 'ar')->all())->toBe([])
            ->and(collect($run->plan['rules'])->contains(fn (array $rule) => ($rule['looked_up'] ?? false) === true))->toBeFalse()
            ->and(($this->arabicRows)($turn))->toHaveCount(1)
            // A rename is still looked up; a pair that only takes words out never is.
            ->and(\App\Service\Studio\StudioArabicLookup::pairs(['rules' => [
                ['type' => 'replace_text', 'pairs' => [['find' => 'בדואר, בפקס או', 'replace' => 'בדואר או'], ['find' => 'בדואר או בפקס', 'replace' => 'בדואר'], ['find' => 'סניף', 'replace' => 'מרכז שירות']]],
                ['type' => 'rename_entity', 'find' => 'המוסד לביטוח לאומי', 'replace' => 'הביטוח הלאומי'],
                ['type' => 'delete_text', 'find' => 'בכתב ברור'],
            ]]))->toBe([
                ['find' => 'סניף', 'replace' => 'מרכז שירות', 'morphology' => 'he_prefixes'],
                ['find' => 'המוסד לביטוח לאומי', 'replace' => 'הביטוח הלאומי', 'morphology' => 'he_prefixes'],
            ]);
    });
});
