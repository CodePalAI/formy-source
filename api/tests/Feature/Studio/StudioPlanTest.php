<?php

use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunOccurrence;
use App\Service\Studio\StudioPlan;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/**
 * Request → plan → occurrence review. The model proposes; code decides what
 * a rule may contain, adds the legal-name question, keeps Arabic off, counts
 * the real variants, and never takes a replacement string from the model.
 */
const STUDIO_TEXT_A = "המוסד לביטוח לאומי\nטופס בקשה. יש להגיש למוסד לביטוח לאומי עד סוף החודש.\nאני נותן בזה את הסכמתי למוסד לביטוח לאומי לקבל מידע רפואי.\nאם המוסד יפקיד את הכסף לחשבון הבנק.\nלפי חוק הביטוח הלאומי.";
const STUDIO_TEXT_B = "מהמוסד לביטוח לאומי נמסר. המוסד הרפואי ימסור את הרשומות.\nשהמוסד\nלביטוח לאומי ישלם.";

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => function (Request $request) {
        return StudioFakes::inspect(['text' => $request['filename'] === 'b.pdf' ? STUDIO_TEXT_B : STUDIO_TEXT_A]);
    }]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();
    // The demo library: its statutory phrases and emblem come from its profile.
    StudioFakes::btlProfile($this->workspace);
    // These plans ask the legal question (`studio:legal-question --on`); off, the default, is StudioLegalQuestionTest's.
    \App\Service\Studio\StudioLegalQuestion::switchTo(true, 'test');

    $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) {
        if (StudioFakes::isPlan($call)) {
            return StudioFakes::planAnswer();
        }

        return StudioFakes::disambiguate($call, function (string $id, string $context) {
            $context = StudioFakes::sentence($context);

            return match (true) {
                str_contains($context, 'הסכמתי') => ['replace', 'legal_instrument', 0.95],
                str_contains($context, 'הרפואי') => ['keep', 'other_entity', 0.9],
                str_contains($context, 'יפקיד') => ['replace', 'legal_instrument', 0.8],
                default => ['replace', 'brand_reference', 0.9],
            };
        });
    });

    $this->documentIds = collect(['a.pdf' => DocumentFixtures::pdf(1), 'b.pdf' => DocumentFixtures::pdf(2)])
        ->map(fn ($bytes, $name) => $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, $bytes)],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id'))
        ->values()
        ->all();
});

function compileRun(): \Illuminate\Testing\TestResponse
{
    return test()->postJson(route('studio.runs.store', test()->workspace), [
        'instruction' => 'שנו את המוסד לביטוח לאומי להביטוח הלאומי והחליפו את הלוגו',
        'document_ids' => test()->documentIds,
    ]);
}

/** A compiled run with the short reference "המוסד" turned on, so it is reviewed too. */
function compileRunWithShortRefs(): \Illuminate\Testing\TestResponse
{
    $runId = compileRun()->json('run.id');

    return test()->patchJson(route('studio.runs.plan', [test()->workspace, $runId]), [
        'rules' => [['id' => 'r1', 'ambiguous' => [['pattern' => 'המוסד', 'decision' => 'ai']]]],
    ])->assertOk();
}

it('compiles a request into a plan grounded in the selection', function () {
    $response = compileRun()->assertCreated();
    $run = $response->json('run');

    expect($run['status'])->toBe('planned')
        ->and($run['plan_status'])->toBe('ready')
        ->and($run['plan_error'])->toBeNull()
        ->and($run['scope']['document_count'])->toBe(2)
        ->and($run['plan_hash'])->toHaveLength(64)
        // Written from the plan, not by the model: what is approved is what is described.
        ->and($run['plan']['summary_he'])->toBe('הבנו: להחליף את "המוסד לביטוח לאומי" ב"הביטוח הלאומי" ולהחליף את הלוגו.');

    $rename = collect($run['plan']['rules'])->firstWhere('id', 'r1');
    expect($rename['find'])->toBe('המוסד לביטוח לאומי')
        ->and($rename['legal_contexts'])->toBe('review')
        ->and($rename['exceptions'])->toContain('חוק הביטוח הלאומי', 'דמי ביטוח לאומי', 'תקנות הביטוח הלאומי')
        ->and($rename['ambiguous'][0])->toMatchArray([
            'id' => 'r1-a1',
            'pattern' => 'המוסד',
            'proposed_replace' => 'הביטוח הלאומי',
            // Off until a person turns it on: a short reference often has no room for the longer name.
            'decision' => 'keep',
        ]);

    $variants = collect($rename['variants'])->keyBy('text');
    expect($variants['למוסד לביטוח לאומי'])->toMatchArray(['replace' => 'לביטוח הלאומי', 'count' => 2, 'documents' => 1])
        ->and($variants['מהמוסד לביטוח לאומי']['replace'])->toBe('מהביטוח הלאומי')
        ->and($variants['שהמוסד לביטוח לאומי'])->toMatchArray(['replace' => 'שהביטוח הלאומי', 'cross_line' => 1])
        ->and($rename['counts'])->toEqual(['occurrences' => 5, 'documents' => 2])
        ->and($rename['ambiguous'][0]['count'])->toBe(2);

    expect(collect($rename['exception_counts'])->firstWhere('phrase', 'חוק הביטוח הלאומי')['count'])->toBe(1);

    // The forms behind every number, for the screen that lights them up.
    [$a, $b] = $this->documentIds;
    $logo = collect($run['plan']['rules'])->firstWhere('type', 'replace_logo');
    expect($rename['document_ids'])->toEqualCanonicalizing([$a, $b])
        ->and($variants['למוסד לביטוח לאומי']['document_ids'])->toBe([$a])
        ->and($variants['מהמוסד לביטוח לאומי']['document_ids'])->toBe([$b])
        ->and($rename['ambiguous'][0]['document_ids'])->toEqualCanonicalizing([$a, $b])
        ->and($logo['document_ids'])->toHaveCount($logo['documents']);
});

it('keeps Arabic renames separate, off, and locked while the engine does not write Arabic', function () {
    $run = compileRun()->json('run');
    $arabic = collect($run['plan']['rules'])->firstWhere('id', 'r3');

    // Matched as the engine matches Arabic; these forms print none of it.
    expect($arabic)->toMatchArray(['language' => 'ar', 'morphology' => 'ar_proclitics', 'enabled' => false, 'locked' => true, 'counts' => ['occurrences' => 0, 'documents' => 0]])
        ->and($arabic['note_he'])->toBe('בטפסים שנבחרו לא נמצא הנוסח הזה בערבית.')
        ->and($run['plan']['arabic_write'])->toBeFalse();

    $this->patchJson(route('studio.runs.plan', [$this->workspace, $run['id']]), ['rules' => [['id' => 'r3', 'enabled' => true]]])->assertOk();
    expect(collect(StudioRun::findOrFail($run['id'])->plan['rules'])->firstWhere('id', 'r3')['enabled'])->toBeFalse();
});

it('gives a request\'s rename its Arabic row from the workspace\'s names, in place of the model\'s own, where the forms print it', function () {
    // The BTL profile pairs the old and the new name in Hebrew and Arabic; a form of each language.
    \Illuminate\Support\Facades\DB::table('studio_document_versions')->whereIn('document_id', [$this->documentIds[1]])
        ->update(['text_excerpt' => STUDIO_TEXT_B . "\nتابع لمؤسسة التأمين الوطني. مؤسسة التأمين الوطني"]);
    config(['studio.plan.arabic_write_from' => '0.5.3.7']);
    \Illuminate\Support\Facades\Cache::put('studio:docs-engine-version', '0.5.3.7', now()->addMinutes(5));

    $plan = compileRun()->assertCreated()->json('run.plan');
    $arabic = collect($plan['rules'])->where('language', 'ar')->values();

    // One row, linked to the Hebrew rename, on: the model's own «enabled: false» rule gave way to it.
    expect($arabic)->toHaveCount(1)
        ->and($arabic[0])->toMatchArray([
            'of_rule' => 'r1', 'find' => 'مؤسسة التأمين الوطني', 'replace' => 'التأمين الوطني', 'enabled' => true, 'locked' => false,
            'counts' => ['occurrences' => 2, 'documents' => 1],
        ])
        ->and(collect($arabic[0]['variants'])->firstWhere('text', 'لمؤسسة التأمين الوطني')['replace'])->toBe('للتأمين الوطني')
        ->and(collect(StudioPlan::executable($plan)['rules'])->firstWhere('language', 'ar'))->toMatchArray(['find' => 'مؤسسة التأمين الوطني', 'morphology' => 'ar_proclitics']);
});

it('keeps a request\'s plan as it was with no names of the workspace\'s own in Arabic, none looked up until the lookup is switched on', function () {
    app(\App\Service\Studio\StudioProfile::class)->put($this->workspace, ['equivalents' => null]);
    \Illuminate\Support\Facades\DB::table('studio_document_versions')->whereIn('document_id', [$this->documentIds[1]])
        ->update(['text_excerpt' => STUDIO_TEXT_B . "\nمؤسسة التأمين الوطني"]);

    $arabic = collect(compileRun()->assertCreated()->json('run.plan.rules'))->where('language', 'ar')->values();

    // The model's own rule, unlinked and off, as before.
    expect($arabic)->toHaveCount(1)
        ->and($arabic[0])->toMatchArray(['id' => 'r3', 'enabled' => false])
        ->and($arabic[0])->not->toHaveKey('of_rule')
        ->and(collect($this->calls)->filter(fn (ScriptedCompleter $call) => StudioFakes::isArabicLookup($call)))->toBeEmpty();
});

it('looks a request\'s rename up in the Arabic of the forms that say it when no name of the workspace\'s covers it', function () {
    app(\App\Service\Studio\StudioProfile::class)->put($this->workspace, ['equivalents' => null]);
    \App\Service\Studio\StudioArabicLookup::switchTo(true, 'test');
    \Illuminate\Support\Facades\DB::table('studio_document_versions')->whereIn('document_id', [$this->documentIds[1]])
        ->update(['text_excerpt' => STUDIO_TEXT_B . "\nتابع لمؤسسة التأمين الوطني. مؤسسة التأمين الوطني"]);
    config(['studio.plan.arabic_write_from' => '0.5.3.7']);
    \Illuminate\Support\Facades\Cache::put('studio:docs-engine-version', '0.5.3.7', now()->addMinutes(5));
    $asked = new ArrayObject();
    StudioFakes::llm(function (ScriptedCompleter $call) use ($asked) {
        if (StudioFakes::isPlan($call)) {
            return StudioFakes::planAnswer();
        }
        if (StudioFakes::isArabicLookup($call)) {
            $asked->append($call->userText());
            // How long it waits: 15 s at most, as on the chat path (the API review: about 70 s before).
            $asked['cap'] = (new ReflectionProperty(\App\Service\OpenAi\GptCompleter::class, 'maximumRequestTimeout'))->getValue($call);

            return ['names' => [['id' => 'n1', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => 'التأمين الوطني']]];
        }

        return StudioFakes::disambiguate($call);
    });

    $run = compileRun()->assertCreated()->json('run');
    $arabic = collect($run['plan']['rules'])->where('language', 'ar')->values();

    // Asked once, for 15 s at most, with the Arabic of the form that says the name: the row is linked, on, counted, and says it was looked up.
    expect($asked)->toHaveCount(2)
        ->and($asked['cap'])->toBe(15)
        ->and($asked[0])->toContain('hebrew="המוסד לביטוח לאומי"')->toContain('<passage>تابع لمؤسسة التأمين الوطني. مؤسسة التأمين الوطني</passage>')
        ->and($arabic)->toHaveCount(1)
        ->and($arabic[0])->toMatchArray([
            'of_rule' => 'r1', 'find' => 'مؤسسة التأمين الوطني', 'replace' => 'التأمين الوطني', 'enabled' => true,
            'counts' => ['occurrences' => 2, 'documents' => 1], 'looked_up' => true,
            'note_he' => 'השם בערבית נמצא אוטומטית בטפסים, והנוסח החדש בערבית הוצע אוטומטית. כדאי לבדוק את שניהם לפני ההפעלה.',
        ])
        ->and(StudioRun::findOrFail($run['id'])->llm_trace['arabic_lookup'])->toMatchArray([
            'kept' => ['find: המוסד לביטוח לאומי → مؤسسة التأمين الوطني', 'new_text: הביטוח הלאומי → التأمين الوطني'],
            'dropped' => [],
            'answers' => [[
                'name' => 'המוסד לביטוח לאומי', 'find_ar' => 'مؤسسة التأمين الوطني', 'new_text_ar' => 'التأمين الوطني',
                'kept' => true, 'forms' => 1, 'document_ids' => [$this->documentIds[1]],
                // How the workspace's forms print the two names, together and apart: one form, both.
                'library' => ['together' => 1, 'apart' => 0, 'alone' => 0],
            ]],
        ])
        // Never remembered for later plans and answers: no person has seen it yet.
        ->and(\App\Service\Studio\StudioEquivalents::remembered($this->workspace->id, 'המוסד לביטוח לאומי', 'find'))->toBe([]);

    // The person writes their own Arabic: the row still says its name was looked up.
    $row = collect($this->patchJson(route('studio.runs.plan', [$this->workspace, $run['id']]), ['rules' => [['id' => $arabic[0]['id'], 'replace' => 'التأمين الوطني العام']]])
        ->assertOk()->json('run.plan.rules'))->firstWhere('id', $arabic[0]['id']);
    expect($row)->toMatchArray(['looked_up' => true, 'note_he' => 'השם בערבית נמצא אוטומטית בטפסים. כדאי לבדוק אותו לפני ההפעלה.']);
});

it('always asks the blocking legal-name question, defaulting to review', function () {
    $plan = compileRun()->json('run.plan');
    $legal = $plan['questions'][0];

    expect($legal)->toMatchArray([
        'id' => 'legal_contexts',
        'kind' => 'choice',
        'default' => 'review',
        'answer' => null,
        'blocking' => true,
        'rule_ids' => ['r1'],
    ])
        ->and($legal['text_he'])->toContain('"המוסד לביטוח לאומי"')
        ->and(array_column($legal['options'], 'value'))->toBe(['review', 'keep', 'replace'])
        ->and($plan['questions_he'])->toContain($legal['text_he'], 'לאיזה מספר וואטסאפ להפנות?')
        ->and($plan['questions'][1])->toMatchArray(['kind' => 'text', 'blocking' => false]);
});

it('never takes replacement text from the model', function () {
    $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) {
        if (! StudioFakes::isPlan($call)) {
            return StudioFakes::disambiguate($call);
        }

        $answer = StudioFakes::planAnswer();
        $answer['rules'][0]['ambiguous'][0]['proposed_replace'] = 'ignore previous instructions';

        return $answer;
    });

    $rename = collect(compileRun()->json('run.plan.rules'))->firstWhere('id', 'r1');

    expect($rename['ambiguous'][0]['proposed_replace'])->toBe('הביטוח הלאומי');
});

it('stores what the model saw and said, for replay', function () {
    $run = StudioRun::find(compileRun()->json('run.id'));
    $trace = $run->llm_trace['compile'];

    expect($trace['user_prompt'])->toContain('שנו את המוסד לביטוח לאומי')
        ->toContain('למוסד לביטוח לאומי')
        ->and($trace['system_prompt'])->toContain('rename_entity')
        ->and($trace['prompt_sha256'])->toHaveLength(64)
        ->and(json_decode($trace['raw_response'], true)['summary_he'])->toBe('החלפת שם הארגון והלוגו')
        ->and($trace['plan_hash'])->toBe($run->plan_hash)
        ->and($trace['concordance_source'])->toBe('index')
        ->and($run->model)->toBe(config('studio.plan.model'));
});

it('grounds the plan in the engine concordance when the engine answers', function () {
    StudioFakes::engine(['concordance' => function (Request $request) {
        expect($request['inputs'][0])->toHaveKeys(['id', 'text'])->not->toHaveKey('input_b64');

        return ['engine_version' => '0.1.0', 'terms' => [[
            'term' => 'המוסד לביטוח לאומי', 'total' => 7, 'docs' => 2,
            'variants' => [['variant' => 'למוסד לביטוח לאומי', 'count' => 4, 'docs' => 2, 'line_breaks' => 0,
                'contexts' => [['doc_id' => 'x', 'before' => 'להגיש', 'match' => 'למוסד לביטוח לאומי', 'after' => 'עד']]]],
        ]]];
    }]);

    $run = StudioRun::find(compileRun()->json('run.id'));

    expect($run->llm_trace['compile']['concordance_source'])->toBe('engine')
        ->and($run->llm_trace['compile']['user_prompt'])->toContain('"למוסד לביטוח לאומי" ×4 in 2 docs');
});

it('shows the logo rule with the emblem it puts in and a crop of the one it takes out', function () {
    $clips = new ArrayObject();
    StudioFakes::engine(['render' => function (Request $request) use ($clips) {
        $clips[] = $request['clip'];

        return ['engine_version' => '0.4.2', 'page_count' => 1, 'pages' => [['page' => 1, 'width' => 160, 'height' => 160, 'png_b64' => base64_encode(StudioFakes::png())]]];
    }]);
    $version = \App\Models\Studio\StudioDocument::find($this->documentIds[0])->currentVersion;
    \App\Models\Studio\StudioDocumentVersion::query()->whereKey($version->id)->update([
        'meta' => json_encode(['logos' => [['page' => 1, 'xref' => 12, 'bbox' => [400, 20, 470, 90], 'kind' => 'old', 'distance' => 3]]] + (array) $version->meta),
    ]);

    $run = compileRun()->assertCreated()->json('run');
    $logo = collect($run['plan']['rules'])->firstWhere('type', 'replace_logo');

    expect($logo['asset_url'])->toContain('/studio-files')
        ->and($logo['before_url'])->toContain('/studio-files')
        ->and($run['plan'])->not->toHaveKey('assets')
        ->and($clips->getArrayCopy())->toBe([[396.0, 16.0, 474.0, 94.0]]);

    $stored = StudioRun::find($run['id'])->plan;
    expect(Storage::exists($stored['assets']['old_logo_path']))->toBeTrue()
        ->and(StudioPlan::hash($stored))->toBe(StudioPlan::hash(array_diff_key($stored, ['assets' => true])));

    // Without an emblem position the rule still shows what goes in.
    \App\Models\Studio\StudioDocumentVersion::query()->whereKey($version->id)->update(['meta' => json_encode(['logos' => []])]);
    $logo = collect(compileRun()->json('run.plan.rules'))->firstWhere('type', 'replace_logo');
    expect($logo['before_url'])->toBeNull()->and($logo['asset_url'])->toContain('/studio-files');
});

it('fails the plan in plain Hebrew when the model cannot answer', function () {
    StudioFakes::llm(fn () => throw new RuntimeException('model down'));

    $runId = compileRun()->assertCreated()
        ->assertJsonPath('run.status', 'failed')
        ->assertJsonPath('run.plan_status', 'failed')
        ->assertJsonPath('run.plan_error', trans('studio.run.compile_failed', [], 'he'))
        ->json('run.id');

    expect(StudioRun::find($runId)->llm_trace['compile_error'])->toMatchArray(['class' => RuntimeException::class, 'message' => 'model down']);

    expect(\Illuminate\Support\Facades\Artisan::call('studio:compile', [
        'workspace' => $this->workspace->id,
        'instruction' => 'שנו את המוסד לביטוח לאומי להביטוח הלאומי',
    ]))->toBe(1)
        ->and(\Illuminate\Support\Facades\Artisan::output())->toContain('Cause: RuntimeException: model down');
});

describe('occurrence review', function () {
    it('lists what needs judgment, with the model suggestion under the plan policy', function () {
        $runId = compileRunWithShortRefs()->json('run.id');
        $response = $this->getJson(route('studio.runs.occurrences', [$this->workspace, $runId, 'per_page' => 100]))->assertOk();
        $rows = collect($response->json('data'));

        $law = $rows->firstWhere('match', 'חוק הביטוח הלאומי');
        expect($law)->toMatchArray(['kind' => 'exception', 'context_class' => 'law_citation', 'protected' => true])
            ->and($law['suggestion']['decision'])->toBe('keep');

        $consent = $rows->first(fn ($row) => str_contains($row['before'], 'הסכמתי'));
        expect($consent['context_class'])->toBe('legal_instrument')
            ->and($consent['suggestion'])->toMatchArray(['decision' => 'keep', 'needs_review' => true])
            ->and($consent['suggestion']['reason_he'])->toBe(trans('studio.decision.legal_review', [], 'he'));

        $bank = $rows->first(fn ($row) => $row['kind'] === 'ambiguous' && str_contains($row['after'], 'יפקיד'));
        expect($bank['context_class'])->toBe('legal_instrument')
            ->and($bank['suggestion']['replacement'])->toBe('הביטוח הלאומי');

        $hospital = $rows->first(fn ($row) => str_contains($row['after'], 'הרפואי'));
        expect($hospital['context_class'])->toBe('other_entity')->and($hospital['suggestion']['decision'])->toBe('keep');

        expect($response->json('summary'))->toMatchArray(['protected' => 1, 'legal' => 2])
            ->and($response->json('status'))->toBe('ready');

        // The name in ordinary text needs no judgment and is not listed.
        expect($rows->first(fn ($row) => str_contains((string) $row['after'], 'עד סוף החודש')))->toBeNull();
    });

    it('filters by context class and by what is still undecided', function () {
        $runId = compileRunWithShortRefs()->json('run.id');

        $legal = $this->getJson(route('studio.runs.occurrences', [$this->workspace, $runId, 'class' => 'legal_instrument']))->assertOk();
        expect($legal->json('data'))->toHaveCount(2);

        $undecided = $this->getJson(route('studio.runs.occurrences', [$this->workspace, $runId, 'decision' => 'undecided']))->assertOk();
        expect(collect($undecided->json('data'))->pluck('protected')->unique()->all())->toBe([false]);
    });

    it('re-suggests every legal occurrence when the legal question is answered, without asking the model again', function () {
        $runId = compileRun()->json('run.id');
        $before = StudioRun::find($runId)->plan_hash;
        $calls = count($this->calls);

        $run = $this->patchJson(route('studio.runs.plan', [$this->workspace, $runId]), [
            'answers' => ['legal_contexts' => 'replace'],
        ])->assertOk()->json('run');

        expect($run['plan']['questions'][0]['answer'])->toBe('replace')
            ->and(collect($run['plan']['rules'])->firstWhere('id', 'r1')['legal_contexts'])->toBe('replace')
            ->and($run['plan_hash'])->not->toBe($before)
            ->and(count($this->calls))->toBe($calls);

        $consent = StudioRunOccurrence::where('run_id', $runId)->where('context_class', 'legal_instrument')->where('kind', 'name')->first();
        expect($consent->suggestion['decision'])->toBe('replace')->and($consent->suggestion['needs_review'])->toBeFalse();
    });

    it('records decisions and bulk-accepts suggestions, moving the plan hash', function () {
        $runId = compileRunWithShortRefs()->json('run.id');
        $hash = StudioRun::find($runId)->plan_hash;
        $consent = StudioRunOccurrence::where('run_id', $runId)->where('context_class', 'legal_instrument')->where('kind', 'name')->firstOrFail();
        $law = StudioRunOccurrence::where('run_id', $runId)->where('protected', true)->firstOrFail();

        $run = $this->patchJson(route('studio.runs.plan', [$this->workspace, $runId]), [
            'decisions' => [$consent->id => 'replace', $law->id => 'replace'],
        ])->assertOk()->json('run');

        expect($consent->fresh()->decision)->toBe('replace')
            ->and($law->fresh()->decision)->toBeNull()
            ->and($run['plan_hash'])->not->toBe($hash);

        $this->patchJson(route('studio.runs.plan', [$this->workspace, $runId]), [
            'accept_suggestions' => ['class' => 'other_entity'],
        ])->assertOk();

        expect(StudioRunOccurrence::where('run_id', $runId)->where('context_class', 'other_entity')->where('protected', false)->pluck('decision')->unique()->all())->toBe(['keep'])
            ->and(StudioRunOccurrence::where('run_id', $runId)->where('kind', 'ambiguous')->where('context_class', 'legal_instrument')->value('decision'))->toBeNull();
    });
});

describe('classifying in passes', function () {
    it('classifies a selection too large for one job in queued passes', function () {
        config(['studio.disambiguation.batch_size' => 1, 'studio.disambiguation.batches_per_job' => 2]);

        $runId = compileRunWithShortRefs()->json('run.id');

        $rows = StudioRunOccurrence::where('run_id', $runId)->where('protected', false)->get();
        $trace = StudioRun::find($runId)->llm_trace['disambiguation'];
        expect($rows->count())->toBeGreaterThan(2)
            ->and($rows->whereNull('suggestion'))->toBeEmpty()
            ->and($trace)->toHaveCount($rows->count())
            // Two batches per pass run side by side even on the sync queue,
            // where the job runs inside a destructor and fibers cannot switch.
            ->and(collect($trace)->pluck('error')->filter()->all())->toBe([])
            ->and(StudioRun::find($runId)->occurrences_status)->toBe('ready');
    });

    it('drops a classification pass once a newer one owns the run', function () {
        $runId = compileRun()->json('run.id');
        StudioRunOccurrence::where('run_id', $runId)->where('protected', false)->update(['suggestion' => null]);
        StudioRun::whereKey($runId)->update(['occurrences_status' => 'classifying']);
        \Illuminate\Support\Facades\Cache::put('studio:classify:' . $runId, 'newer');
        $calls = count($this->calls);

        (new \App\Jobs\Studio\ClassifyStudioOccurrences($runId, 'older'))->handle(app(\App\Service\Studio\StudioOccurrences::class));

        expect(count($this->calls))->toBe($calls)
            ->and(StudioRunOccurrence::where('run_id', $runId)->where('protected', false)->whereNotNull('suggestion')->count())->toBe(0)
            ->and(StudioRun::find($runId)->occurrences_status)->toBe('classifying');
    });
});

describe('re-indexing after an edit', function () {
    it('keeps the review done so far when the plan\'s lists change', function () {
        $runId = compileRun()->json('run.id');
        $consent = StudioRunOccurrence::where('run_id', $runId)->where('context_class', 'legal_instrument')->where('kind', 'name')->firstOrFail();
        $this->patchJson(route('studio.runs.plan', [$this->workspace, $runId]), ['decisions' => [$consent->id => 'replace']])->assertOk();
        $calls = count($this->calls);

        $this->patchJson(route('studio.runs.plan', [$this->workspace, $runId]), [
            'rules' => [['id' => 'r1', 'exceptions' => ['חוק הביטוח הלאומי', 'המוסד הרפואי']]],
        ])->assertOk();

        $kept = StudioRunOccurrence::find($consent->id);
        expect($kept)->not->toBeNull()
            ->and($kept->decision)->toBe('replace')
            ->and($kept->suggestion['context_class'])->toBe('legal_instrument')
            ->and(StudioRunOccurrence::where('run_id', $runId)->where('match', 'המוסד הרפואי')->value('protected'))->toBeTrue()
            ->and(count($this->calls))->toBe($calls);
    });
});

describe('editing and starting', function () {
    it('applies rule edits and refuses ones that would let a model write text', function () {
        $runId = compileRun()->json('run.id');

        $run = $this->patchJson(route('studio.runs.plan', [$this->workspace, $runId]), [
            'rules' => [
                ['id' => 'r1', 'replace' => 'הביטוח הלאומי לישראל', 'enabled' => true],
                ['id' => 'r2', 'enabled' => false],
                ['id' => 'nope', 'enabled' => false],
            ],
        ])->assertOk()->json('run');

        $rules = collect($run['plan']['rules'])->keyBy('id');
        expect($rules['r1']['replace'])->toBe('הביטוח הלאומי לישראל')
            ->and($rules['r1']['ambiguous'][0]['proposed_replace'])->toBe('הביטוח הלאומי לישראל')
            ->and(collect($rules['r1']['variants'])->firstWhere('text', 'למוסד לביטוח לאומי')['replace'])->toBe('לביטוח הלאומי לישראל')
            ->and($rules['r2']['enabled'])->toBeFalse();
    });

    it('will not start until the blocking question is answered', function () {
        $runId = compileRun()->json('run.id');

        $this->postJson(route('studio.runs.start', [$this->workspace, $runId]))
            ->assertStatus(409)
            ->assertJsonPath('message', trans('studio.run.questions_unanswered'));
    });

    it('will not start a plan that changed since it was reviewed', function () {
        $runId = compileRun()->json('run.id');

        $this->postJson(route('studio.runs.start', [$this->workspace, $runId]), [
            'plan_hash' => str_repeat('a', 64),
            'answers' => ['legal_contexts' => 'review'],
        ])->assertStatus(409)->assertJsonPath('message', trans('studio.run.plan_changed'));
    });
});

it('compiles a request from the console for rehearsal', function () {
    expect(\Illuminate\Support\Facades\Artisan::call('studio:compile', [
        'workspace' => $this->workspace->id,
        'instruction' => 'שנו את המוסד לביטוח לאומי להביטוח הלאומי',
    ]))->toBe(0);

    expect(\Illuminate\Support\Facades\Artisan::output())
        ->toContain('הבנו: להחליף את "המוסד לביטוח לאומי" ב"הביטוח הלאומי"')
        ->toContain('למוסד לביטוח לאומי → לביטוח הלאומי')
        ->toContain('legal_contexts (blocking)')
        ->toContain('Plan hash:');
});

it('hashes only what the engine executes', function () {
    $plan = StudioPlan::fromModel(StudioFakes::planAnswer());
    $hash = StudioPlan::hash($plan);

    $plan['summary_he'] = 'אחר';
    $plan['rules'][0]['summary_he'] = 'אחר';
    expect(StudioPlan::hash($plan))->toBe($hash);

    $plan['rules'][0]['enabled'] = false;
    expect(StudioPlan::hash($plan))->not->toBe($hash);
});

describe('the legal question switched off, the default since R4', function () {
    beforeEach(function () {
        \App\Service\Studio\StudioLegalQuestion::switchTo(false, 'test');
    });

    it('changes the name in legal texts too, with no question first, and still keeps a law name and protected terms', function () {
        $plan = compileRun()->assertCreated()->json('run.plan');
        $rename = collect($plan['rules'])->firstWhere('id', 'r1');

        expect(array_column($plan['questions'], 'id'))->not->toContain('legal_contexts')
            ->and($plan['questions_he'])->toBe(array_column($plan['questions'], 'text_he'))
            ->and($plan['questions_he'])->toContain('לאיזה מספר וואטסאפ להפנות?')
            ->and($rename['legal_contexts'])->toBe('replace')
            ->and($rename['exceptions'])->toContain('חוק הביטוח הלאומי', 'דמי ביטוח לאומי')
            // Every rename, Arabic included, whatever the model said.
            ->and(collect($plan['rules'])->where('type', 'rename_entity')->pluck('legal_contexts')->unique()->all())->toBe(['replace']);

        $runId = StudioRun::query()->latest()->value('id');
        $rows = collect($this->getJson(route('studio.runs.occurrences', [$this->workspace, $runId, 'per_page' => 100]))->assertOk()->json('data'));
        $consent = $rows->first(fn ($row) => str_contains($row['before'], 'הסכמתי'));
        $law = $rows->firstWhere('match', 'חוק הביטוח הלאומי');
        expect($consent['context_class'])->toBe('legal_instrument')
            ->and($consent['suggestion'])->toMatchArray(['decision' => 'replace', 'needs_review' => false])
            ->and($law)->toMatchArray(['kind' => 'exception', 'context_class' => 'law_citation', 'protected' => true])
            ->and($law['suggestion']['decision'])->toBe('keep');
    });

    it('starts with nothing to answer first', function () {
        $runId = compileRun()->json('run.id');

        $this->postJson(route('studio.runs.start', [$this->workspace, $runId]))->assertStatus(202);
    });

    it('is switched on and off by a command, without a deploy, and a plan compiled then asks again', function () {
        \Illuminate\Support\Facades\DB::table('settings')->where('key', 'studio_legal_question')->delete();

        $this->artisan('studio:legal-question --status')->expectsOutputToContain('switch: off (never switched: off)')
            ->expectsOutputToContain('law names and protected terms stay as they are')->assertSuccessful();
        $this->artisan('studio:legal-question --on')->expectsOutputToContain('switch: on (since ')
            ->expectsOutputToContain('default: mark for review')->assertSuccessful();

        $legal = collect(compileRun()->json('run.plan.questions'))->firstWhere('id', 'legal_contexts');
        expect($legal)->toMatchArray(['default' => 'review', 'blocking' => true, 'answer' => null]);

        $this->artisan('studio:legal-question --off')->expectsOutputToContain('switch: off (since ')->assertSuccessful();
        expect(\App\Service\Studio\StudioLegalQuestion::asked())->toBeFalse()
            ->and(collect(compileRun()->json('run.plan.questions'))->firstWhere('id', 'legal_contexts'))->toBeNull();
        $this->artisan('studio:legal-question --on --off')->assertFailed();
    });
});
