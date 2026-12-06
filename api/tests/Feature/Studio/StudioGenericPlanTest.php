<?php

use App\Models\Studio\StudioRun;
use App\Service\Studio\StudioPlan;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/**
 * Generic plan rules: literal replacements, deletions and footer lines,
 * counted from the selection, described from the plan, and validated in
 * code — a find that is not in the documents goes back to the model, and
 * never runs.
 */
const GENERIC_TEXTS = [
    'a.pdf' => "לשאלות ובירורים ניתן להתקשר למוקד *6050 או 04-8812345.\nאת הטופס יש לשלוח בדואר, בפקס או בתיבת השירות של הסניף.",
    'b.pdf' => "לשאלות ניתן להתקשר 04 - 881 2345 או למוקד *6050.\nאת הטופס יש לשלוח בדואר ,בפקס או בתיבת השירות.\nמספר הפקס: 02-6709999",
];

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect(['text' => GENERIC_TEXTS[(string) $request['filename']]])]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $this->ids = [];
    foreach (array_keys(GENERIC_TEXTS) as $index => $name) {
        $this->ids[] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf($index + 1))],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    }

    $this->plans = [];
    $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => StudioFakes::isPlan($call)
        ? (array_shift($this->plans) ?? throw new RuntimeException('no scripted plan'))
        : StudioFakes::disambiguate($call));
});

function genericRule(array $fields): array
{
    return array_merge([
        'id' => 'r1', 'type' => 'replace_text', 'enabled' => true, 'summary_he' => 'ignored', 'language' => 'he',
        'find' => null, 'replace' => null, 'pairs' => [], 'morphology' => null, 'whole_word' => true, 'digits_flexible' => null,
        'scope' => null, 'extra_variants' => [], 'exceptions' => [], 'ambiguous' => [], 'asset' => null, 'match' => null,
        'text' => null, 'placement' => null, 'style' => null, 'skip_if_present' => null, 'value' => null,
        'only_if_changed' => null, 'note_he' => null,
    ], $fields);
}

function genericPlan(array $rules, array $unsupported = []): array
{
    return ['summary_he' => 'the model\'s own summary', 'rules' => $rules, 'questions_he' => [], 'unsupported' => $unsupported];
}

function compileGeneric(string $instruction = 'החליפו את 04-8812345 ב-08-6060606'): array
{
    return test()->postJson(route('studio.runs.store', test()->workspace), ['instruction' => $instruction, 'document_ids' => test()->ids])
        ->assertCreated()->json('run');
}

it('counts a phone number in every layout and leaves the call centre alone', function () {
    $this->plans[] = genericPlan([genericRule(['pairs' => [['find' => '04-8812345', 'replace' => '08-6060606']], 'morphology' => 'none', 'digits_flexible' => true])]);

    $run = compileGeneric();
    $rule = $run['plan']['rules'][0];

    expect($rule)->toMatchArray(['type' => 'replace_text', 'morphology' => 'none', 'digits_flexible' => true, 'whole_word' => true])
        ->and($rule['pairs'][0]['counts'])->toEqual(['occurrences' => 2, 'documents' => 2])
        ->and(collect($rule['pairs'][0]['variants'])->pluck('text')->all())->toEqualCanonicalizing(['04-8812345', '04 - 881 2345'])
        ->and($rule['pairs'][0]['variants'][0]['replacement'])->toBe('08-6060606')
        ->and($rule['summary_he'])->toBe('להחליף את "04-8812345" ב"08-6060606" — 2 מופעים ב-2 טפסים.')
        ->and($run['plan']['summary_he'])->toBe('הבנו: להחליף את "04-8812345" ב"08-6060606".')
        ->and(StudioPlan::executable(StudioRun::find($run['id'])->plan)['rules'][0])->toBe([
            'id' => 'r1', 'type' => 'replace_text', 'pairs' => [['find' => '04-8812345', 'replace' => '08-6060606']],
            'morphology' => 'none', 'whole_word' => true, 'digits_flexible' => true, 'exceptions' => [],
        ]);
});

it('keeps a Hebrew prefix in front of the replacement and shows a deletion before and after', function () {
    $this->plans[] = genericPlan([
        genericRule(['pairs' => [['find' => 'בדואר, בפקס או', 'replace' => 'בדואר או']], 'morphology' => 'none']),
        genericRule(['id' => 'r2', 'type' => 'delete_text', 'find' => 'מספר הפקס: 02-6709999', 'scope' => 'line', 'morphology' => 'none']),
    ]);

    $run = compileGeneric('הסירו את הפקס מהוראות המשלוח');
    [$replace, $delete] = $run['plan']['rules'];

    // Spacing around the comma is not significant: "בדואר ,בפקס או" is the same wording.
    expect($replace['pairs'][0]['counts'])->toEqual(['occurrences' => 2, 'documents' => 2])
        ->and($delete)->toMatchArray(['type' => 'delete_text', 'scope' => 'line', 'counts' => ['occurrences' => 1, 'documents' => 1]])
        ->and($delete['sample'])->toEqual(['before' => 'מספר הפקס: 02-6709999', 'after' => ''])
        ->and($delete['summary_he'])->toBe('למחוק את השורות שבהן מופיע "מספר הפקס: 02-6709999" — מופע אחד בטופס אחד.');
});

it('sends a find that is not in the documents back to the model, and drops it if it stays wrong', function () {
    $this->plans[] = genericPlan([genericRule(['pairs' => [['find' => '03-1111111', 'replace' => '08-6060606']], 'digits_flexible' => true])]);
    $this->plans[] = genericPlan([genericRule(['pairs' => [['find' => '04-8812345', 'replace' => '08-6060606']], 'digits_flexible' => true])]);

    $run = compileGeneric();
    $trace = StudioRun::find($run['id'])->llm_trace['compile'];

    expect($run['plan']['rules'][0]['pairs'][0]['find'])->toBe('04-8812345')
        ->and($this->calls[1]->userText())->toContain('"03-1111111" does not appear in the selected documents')
        ->and($trace['attempts'])->toHaveCount(2)
        ->and($trace['attempts'][0]['problems'][0])->toContain('03-1111111');

    $this->plans = array_fill(0, 3, genericPlan([genericRule(['pairs' => [['find' => 'דואר אלקטרוני', 'replace' => 'מייל']], 'morphology' => 'he_prefixes'])]));
    $plan = compileGeneric('החליפו דואר אלקטרוני במייל')['plan'];

    expect($plan['rules'])->toBe([])
        ->and($plan['unsupported'][0])->toMatchArray(['text_he' => 'דואר אלקטרוני', 'reason_he' => trans('studio.plan.not_found', ['find' => 'דואר אלקטרוני'], 'he')])
        ->and($plan['summary_he'])->toStartWith(trans('studio.plan.summary.none', [], 'he'));
});

it('turns off the later of two rules that change the same text', function () {
    $this->plans = array_fill(0, 3, genericPlan([
        genericRule(['pairs' => [['find' => 'בדואר, בפקס או', 'replace' => 'בדואר או']], 'morphology' => 'none']),
        genericRule(['id' => 'r2', 'type' => 'delete_text', 'find' => 'בפקס', 'scope' => 'span', 'morphology' => 'none']),
    ]));

    $rules = collect(compileGeneric('הסירו את בפקס')['plan']['rules'])->keyBy('id');

    expect($rules['r1']['enabled'])->toBeTrue()
        ->and($rules['r2']['enabled'])->toBeFalse()
        ->and($rules['r2']['note_he'])->toBe(trans('studio.plan.overlap', [], 'he'));
});

it('lists what cannot be done, including a line anchored to other text', function () {
    $this->plans[] = genericPlan(
        [genericRule(['type' => 'insert_text', 'text' => 'אפשר לפנות אלינו גם בוואטסאפ 050-0000000', 'placement' => 'below_header', 'skip_if_present' => 'וואטסאפ'])],
        [['text_he' => 'לשלוח את הקבצים במייל', 'reason_he' => 'הסטודיו לא שולח קבצים', 'alternative_he' => 'אפשר להוריד את הקבצים כ-ZIP']],
    );

    $plan = compileGeneric('הוסיפו שורת וואטסאפ אחרי שורת המוקד ושלחו לי את הקבצים')['plan'];

    expect($plan['rules'][0])->toMatchArray(['type' => 'insert_text', 'placement' => 'footer', 'counts' => ['documents' => 2]])
        ->and($plan['rules'][0])->not->toHaveKey('unsupported')
        ->and(array_column($plan['unsupported'], 'text_he'))->toBe(['לשלוח את הקבצים במייל', 'אפשר לפנות אלינו גם בוואטסאפ 050-0000000'])
        ->and($plan['summary_he'])->toEndWith(trans('studio.plan.summary.unsupported_note', [], 'he'));
});

it('recounts a pair a person edits', function () {
    $this->plans[] = genericPlan([genericRule(['pairs' => [['find' => '04-8812345', 'replace' => '08-6060606']], 'digits_flexible' => true])]);
    $run = compileGeneric();

    $edited = $this->patchJson(route('studio.runs.plan', [$this->workspace, $run['id']]), [
        'rules' => [['id' => 'r1', 'pairs' => [['find' => '*6050', 'replace' => '*7070']]]],
    ])->assertOk()->json('run.plan.rules.0');

    expect($edited['pairs'][0])->toMatchArray(['find' => '*6050', 'replace' => '*7070', 'counts' => ['occurrences' => 2, 'documents' => 2]])
        ->and($edited['summary_he'])->toBe('להחליף את "*6050" ב"*7070" — 2 מופעים ב-2 טפסים.');
});

it('lists the forms each rule, pair and wording would change, outside what is approved', function () {
    $this->plans[] = genericPlan([
        genericRule(['pairs' => [['find' => '04-8812345', 'replace' => '08-6060606']], 'morphology' => 'none', 'digits_flexible' => true]),
        genericRule(['id' => 'r2', 'type' => 'delete_text', 'find' => 'מספר הפקס: 02-6709999', 'scope' => 'line', 'morphology' => 'none']),
        genericRule(['id' => 'r3', 'type' => 'insert_text', 'text' => 'אפשר לפנות אלינו גם בוואטסאפ 050-0000000', 'skip_if_present' => 'וואטסאפ']),
    ]);

    $run = compileGeneric('החליפו את 04-8812345 ב-08-6060606, מחקו את שורת מספר הפקס והוסיפו: אפשר לפנות אלינו גם בוואטסאפ 050-0000000');
    $rules = collect($run['plan']['rules'])->keyBy('id');
    [$a, $b] = $this->ids;
    $wordings = collect($rules['r1']['pairs'][0]['variants'])->mapWithKeys(fn (array $variant) => [$variant['text'] => $variant['document_ids']]);

    expect($rules['r1']['document_ids'])->toEqualCanonicalizing([$a, $b])
        ->and($rules['r1']['pairs'][0]['document_ids'])->toEqualCanonicalizing([$a, $b])
        ->and($wordings->all())->toEqual(['04-8812345' => [$a], '04 - 881 2345' => [$b]])
        ->and($rules['r2']['document_ids'])->toBe([$b])
        ->and($rules['r3'])->toMatchArray(['documents' => 2, 'counts' => ['documents' => 2]])
        ->and($rules['r3']['document_ids'])->toEqualCanonicalizing([$a, $b])
        ->and(json_encode(StudioPlan::executable(StudioRun::find($run['id'])->plan)))->not->toContain('document_ids');
});

it('sends a replacement to an engine without generic rules as literal renames of the counted wordings, and holds deletions back', function () {
    config(['studio.engine.generic_rules' => false]);
    $this->plans[] = genericPlan([
        genericRule(['pairs' => [['find' => '04-8812345', 'replace' => '08-6060606']], 'digits_flexible' => true]),
        genericRule(['id' => 'r2', 'type' => 'delete_text', 'find' => 'מספר הפקס: 02-6709999', 'scope' => 'line', 'morphology' => 'none']),
    ]);

    $run = compileGeneric();
    $executable = StudioPlan::executable(StudioRun::find($run['id'])->plan)['rules'];

    expect($executable)->toHaveCount(1)
        ->and($executable[0])->toMatchArray(['id' => 'r1', 'type' => 'rename_entity', 'morphology' => 'literal', 'replace' => '08-6060606', 'legal_contexts' => 'replace'])
        ->and(array_merge([$executable[0]['find']], $executable[0]['extra_variants']))->toEqualCanonicalizing(['04-8812345', '04 - 881 2345'])
        ->and($run['plan']['rules'][0]['type'])->toBe('replace_text')
        ->and($run['plan']['unsupported'][0])->toMatchArray(['text_he' => 'מספר הפקס: 02-6709999', 'reason_he' => trans('studio.plan.delete_soon', [], 'he')]);
});
