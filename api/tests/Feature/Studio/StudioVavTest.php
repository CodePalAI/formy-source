<?php

use App\Models\Studio\StudioRun;
use App\Service\Studio\StudioMorphology;
use App\Service\Studio\StudioPlan;
use App\Service\Studio\StudioTextAnalyzer;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/**
 * Hebrew writes a consonantal ו that opens a word once ("ועדה"), and twice
 * once a prefix comes before it ("בוועדה", "לוועדה", "הוועדה"); forms print
 * it single too ("לועדה"). A question finds every spelling, a change changes
 * every spelling, and each replacement keeps the spelling of the occurrence
 * it replaces. Lines from the demo library (forms 3532, 7849, 759, 8201,
 * 231 and a defective one).
 */
const VAV_TEXTS = [
    '3532.pdf' => 'אני מסכים להעברת התביעה לוועדה רפואית לצורך קביעת דרגת הנכות.',
    '7849.pdf' => "יש להתייצב בוועדה רפואית במועד שנקבע.\nלפנות ל'יד מכוונת' לקבלת ייעוץ והכנה לקראת הוועדה הרפואית בחינם. אם לא תגיע לוועדה הרפואית, התביעה תידחה.",
    '759.pdf' => 'איגרת למוזמן לוועדה רפואית. בוועדה הרפואית ייבדקו המסמכים.',
    '8201.pdf' => 'ניתן לערער על ההחלטה בוועדה לעררים בתוך 30 יום.',
    '231.pdf' => 'בקשה לקביעת מועד וועדה רפואית והטסת עובד זר לישראל.',
    'old.pdf' => 'בדבר קביעת דרגת נכות לנפגעי עבודה, להפנותך לועדה רפואית לשם בדיקה מחודשת.',
    'single.pdf' => 'את הבקשה יש להגיש לועדה הרפואית בסניף הקרוב.',
];

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect(['text' => VAV_TEXTS[(string) $request['filename']]])]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $this->ids = [];
    foreach (array_keys(VAV_TEXTS) as $index => $name) {
        $this->ids[$name] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf($index + 1))],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    }

    $this->plans = [];
    StudioFakes::llm(fn (ScriptedCompleter $call) => StudioFakes::isPlan($call)
        ? (array_shift($this->plans) ?? throw new RuntimeException('no scripted plan'))
        : StudioFakes::disambiguate($call));
});

function vavRule(array $fields): array
{
    return array_merge([
        'id' => 'r1', 'type' => 'replace_text', 'enabled' => true, 'summary_he' => 'ignored', 'language' => 'he',
        'find' => null, 'replace' => null, 'pairs' => [], 'morphology' => 'he_prefixes', 'whole_word' => true, 'digits_flexible' => false,
        'scope' => null, 'extra_variants' => [], 'exceptions' => [], 'ambiguous' => [], 'asset' => null, 'match' => null,
        'text' => null, 'placement' => null, 'style' => null, 'skip_if_present' => null, 'value' => null,
        'only_if_changed' => null, 'note_he' => null,
    ], $fields);
}

function vavRun(object $test, array $rule, string $instruction): array
{
    $test->plans[] = ['summary_he' => 'x', 'rules' => [$rule], 'questions_he' => [], 'unsupported' => []];

    return $test->postJson(route('studio.runs.store', $test->workspace), ['instruction' => $instruction, 'document_ids' => array_values($test->ids)])
        ->assertCreated()->json('run');
}

it('finds every spelling of a word that opens with a consonantal ו, as a question does', function () {
    $analyzer = new StudioTextAnalyzer();
    $found = fn (string $phrase, string $morphology) => array_keys(array_filter(VAV_TEXTS, fn (string $text) => preg_match($analyzer->phraseRegex($phrase, $morphology), $text) === 1));

    expect($found('ועדה רפואית', 'he_prefixes'))->toBe(['3532.pdf', '7849.pdf', '759.pdf', '231.pdf', 'old.pdf'])
        ->and($found('הוועדה הרפואית', 'he_definite_np'))->toBe(['7849.pdf', '759.pdf', 'single.pdf'])
        ->and($found('ועדה', 'he_prefixes'))->toBe(array_keys(VAV_TEXTS))
        // As written, it is as written.
        ->and($found('ועדה רפואית', 'none'))->toBe([])
        ->and($found('לוועדה רפואית', 'none'))->toBe(['3532.pdf', '759.pdf'])
        // The corpus's second spellings still come first.
        ->and(preg_match($analyzer->phraseRegex('וואטסאפ', 'he_prefixes'), 'שלחו בווצאפ'))->toBe(1);

    $concordance = $analyzer->concordance(VAV_TEXTS, ['ועדה רפואית']);
    expect(collect($concordance[0]['variants'])->pluck('text')->sort()->values()->all())
        ->toBe(['בוועדה רפואית', 'וועדה רפואית', 'לוועדה רפואית', 'לועדה רפואית'])
        ->and($concordance[0]['documents'])->toBe(5);
});

it('changes every spelling, each replacement spelled as the occurrence it replaces', function () {
    $run = vavRun($this, vavRule(['pairs' => [['find' => 'ועדה רפואית', 'replace' => 'ועדה מחוזית']]]), 'החליפו ועדה רפואית בוועדה מחוזית');
    $pair = $run['plan']['rules'][0]['pairs'][0];
    $replacements = collect($pair['variants'])->pluck('replacement', 'text')->all();

    expect($pair['counts'])->toEqual(['occurrences' => 5, 'documents' => 5])
        ->and($replacements)->toEqual([
            'לוועדה רפואית' => 'לוועדה מחוזית',
            'בוועדה רפואית' => 'בוועדה מחוזית',
            'וועדה רפואית' => 'וועדה מחוזית',
            // A form that prints it single keeps it single.
            'לועדה רפואית' => 'לועדה מחוזית',
        ])
        // The engine reads a phrase as written: both spellings go out, each to its own.
        ->and(StudioPlan::executable(StudioRun::find($run['id'])->plan)['rules'][0]['pairs'])->toBe([
            ['find' => 'ועדה רפואית', 'replace' => 'ועדה מחוזית'],
            ['find' => 'וועדה רפואית', 'replace' => 'וועדה מחוזית'],
        ]);
});

it('changes a definite name in both spellings, and a deletion takes both', function () {
    $run = vavRun($this, vavRule([
        'pairs' => [['find' => 'הוועדה הרפואית', 'replace' => 'הוועדה המחוזית']],
        'morphology' => StudioMorphology::DEFINITE,
        'exceptions' => ['ועדה לעררים'],
    ]), 'החליפו את הוועדה הרפואית בוועדה המחוזית');
    $pair = $run['plan']['rules'][0]['pairs'][0];
    $rule = StudioPlan::executable(StudioRun::find($run['id'])->plan)['rules'][0];

    expect(collect($pair['variants'])->pluck('replacement', 'text')->all())->toEqual([
        'הוועדה הרפואית' => 'הוועדה המחוזית',
        'לוועדה הרפואית' => 'לוועדה המחוזית',
        'בוועדה הרפואית' => 'בוועדה המחוזית',
        'לועדה הרפואית' => 'לועדה המחוזית',
    ])
        ->and($rule['pairs'])->toBe([
            ['find' => 'הוועדה הרפואית', 'replace' => 'הוועדה המחוזית'],
            ['find' => 'הועדה הרפואית', 'replace' => 'הועדה המחוזית'],
        ])
        ->and($rule['exceptions'])->toBe(['ועדה לעררים', 'וועדה לעררים']);

    $deletion = StudioPlan::executable(['rules' => [vavRule(['type' => 'delete_text', 'find' => 'ועדה רפואית', 'scope' => 'span'])]])['rules'][0];
    expect($deletion['finds'])->toBe(['ועדה רפואית', 'וועדה רפואית']);
});

it('reads the prefix of a doubled or a single ו, and spells a replacement either way', function () {
    expect(StudioMorphology::prefixOf('בוועדה הרפואית', 'הוועדה הרפואית'))->toBe('ב')
        ->and(StudioMorphology::prefixOf('והוועדה הרפואית', 'הוועדה הרפואית'))->toBe('וה')
        ->and(StudioMorphology::prefixOf('לועדה הרפואית', 'הוועדה הרפואית'))->toBe('ל')
        ->and(StudioMorphology::prefixOf('הוועדה הרפואית', 'הועדה הרפואית'))->toBe('ה')
        ->and(StudioMorphology::withVav('הוועדה המחוזית', false, StudioMorphology::DEFINITE))->toBe('הועדה המחוזית')
        ->and(StudioMorphology::withVav('ועדה מחוזית', true, 'he_prefixes'))->toBe('וועדה מחוזית')
        ->and(StudioMorphology::withVav('גוף מחוזי', true, 'he_prefixes'))->toBe('גוף מחוזי')
        ->and(StudioMorphology::otherVavSpelling('וואטסאפ', 'he_prefixes'))->toBeNull()
        ->and(StudioMorphology::otherVavSpelling('ועדה', 'none'))->toBe('וועדה');
});

it('says on the plan, and keeps for review, a rename\'s other spelling the engine does not read', function () {
    $rename = vavRule([
        'type' => 'rename_entity', 'pairs' => [], 'find' => 'הוועדה הרפואית', 'replace' => 'הוועדה המחוזית',
        'morphology' => StudioMorphology::DEFINITE, 'whole_word' => null, 'digits_flexible' => null,
    ]);
    $run = vavRun($this, $rename, 'שנו את הוועדה הרפואית לוועדה המחוזית');
    $rule = $run['plan']['rules'][0];
    $report = collect($run['plan']['unsupported'])->firstWhere('text_he', '"לועדה הרפואית" בכתיב אחר');

    // What the engine changes: the doubled spelling; the single one is said.
    expect(collect($rule['variants'])->pluck('text')->sort()->values()->all())->toBe(['בוועדה הרפואית', 'הוועדה הרפואית', 'לוועדה הרפואית'])
        ->and($report)->not->toBeNull()
        ->and($report['reason_he'])->toBe('בטופס אחד "הוועדה הרפואית" כתוב בכתיב אחר של האות ו (למשל "לועדה הרפואית"), ושם לא נשנה אותו אוטומטית.')
        ->and($report['document_ids'])->toBe([$this->ids['single.pdf']]);

    // Annotated again (a patch), it is said once.
    $again = app(\App\Service\Studio\StudioPlanAnnotator::class)->annotate(StudioRun::find($run['id']), StudioRun::find($run['id'])->plan);
    expect(collect($again['unsupported'])->where('text_he', '"לועדה הרפואית" בכתיב אחר'))->toHaveCount(1);

    // The document keeps its single spelling and waits for a person.
    $text = (string) \App\Models\Studio\StudioDocument::find($this->ids['single.pdf'])->currentVersion->text_excerpt;
    $kept = collect(app(StudioTextAnalyzer::class)->matches($text, 'הוועדה הרפואית'))->filter(fn (array $match) => StudioMorphology::otherVav($match['text'], 'הוועדה הרפואית', StudioMorphology::DEFINITE));
    expect($kept)->toHaveCount(1);

    // An engine that reads either spelling: nothing to say, everything counted.
    config(['studio.plan.vav_renames_from' => '0.1.0']);
    \Illuminate\Support\Facades\Cache::forget('studio:docs-engine-version');
    $aware = app(\App\Service\Studio\StudioPlanAnnotator::class)->annotate(StudioRun::find($run['id']), StudioRun::find($run['id'])->plan);
    expect(collect($aware['rules'][0]['variants'])->pluck('text'))->toContain('לועדה הרפואית')
        ->and(collect($aware['unsupported'])->where('text_he', '"לועדה הרפואית" בכתיב אחר'))->toHaveCount(0);
});

it('keeps a run\'s document with the other spelling for review, never green, until the engine reads it', function () {
    $run = new StudioRun(['plan' => ['rules' => [vavRule(['type' => 'rename_entity', 'find' => 'הוועדה הרפואית', 'replace' => 'הוועדה המחוזית', 'morphology' => StudioMorphology::DEFINITE])]]]);
    $base = new \App\Models\Studio\StudioDocumentVersion(['text_excerpt' => VAV_TEXTS['single.pdf'] . ' ' . VAV_TEXTS['7849.pdf']]);
    $kept = new ReflectionMethod(\App\Service\Studio\StudioItemProcessor::class, 'withVavKept');
    $qa = fn () => $kept->invoke(app(\App\Service\Studio\StudioItemProcessor::class), ['grade' => 'green', 'reasons_he' => [], 'reason_codes' => []], $run, $base);

    expect($qa())->toMatchArray(['grade' => 'yellow', 'reasons_he' => ['מופע אחד בכתיב אחר של האות ו לא שונה – לבדיקה.'], 'reason_codes' => ['review_needed']]);

    config(['studio.plan.vav_renames_from' => '0.1.0']);
    \Illuminate\Support\Facades\Cache::forget('studio:docs-engine-version');
    expect($qa()['grade'])->toBe('green');
});
