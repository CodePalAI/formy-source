<?php

use App\Service\AI\Prompts\Studio\GenerateStudioFormSpecPrompt;
use App\Service\Studio\StudioFormGenerator;
use App\Service\Studio\StudioFormSpec;

uses(Tests\TestCase::class);

/**
 * A new form's follow-up turns change it by ops: what no op names stays
 * exactly as it was. Checked on the hybrid-work form production made on
 * October 15 (tests/fixtures/studio-form-hybrid-t1.json, -t2.json), where
 * "הוסיפו סעיף פרטי בנק" had regenerated everything.
 */
function hybridSpec(string $turn): array
{
    $generator = app(StudioFormGenerator::class);

    return $generator->normalize(json_decode(file_get_contents(base_path("tests/fixtures/studio-form-hybrid-{$turn}.json")), true), ['form_code_prefix' => null]);
}

/** Sections by id, without the numbers their order gives them. */
function sectionsById(array $spec): array
{
    return collect($spec['sections'])->mapWithKeys(fn (array $section) => [$section['id'] => array_diff_key($section, ['n' => true])])->all();
}

it('names every field type the engine renders, by the engine\'s own names', function () {
    // The engine's one list: the set written in r2.py, a one-level literal
    // of quoted names (an engine test keeps it so).
    preg_match('/^FIELD_TYPES\s*=\s*\{([^}]*)\}/m', (string) file_get_contents(base_path('../services/docs-engine/app/generate/r2.py')), $match);
    preg_match_all('/"([a-z_]+)"/', $match[1] ?? '', $found);
    $types = $found[1];

    // What a new form is made of; a stored one-tick "checkbox" also needs
    // the engine release that renders it, which ships with this one.
    expect($types)->not->toBeEmpty()
        ->and(array_diff(GenerateStudioFormSpecPrompt::FIELD_TYPES, $types))->toBe([]);
});

it('gives a stored spec ids once, keeps them, and keeps its one-tick "checkbox" fields', function () {
    $spec = hybridSpec('t1');

    expect(array_column($spec['sections'], 'id'))->toBe(['s1', 's2', 's3', 's4'])
        ->and($spec['sections'][0]['rows'][0][0])->toMatchArray(['id' => 'f1', 'label' => 'שם מלא'])
        ->and($spec['sections'][1]['rows'][0][0])->toMatchArray(['type' => 'checkbox', 'label' => 'יום ראשון', 'options' => []])
        ->and(StudioFormSpec::withIds($spec))->toBe($spec)
        ->and(app(StudioFormGenerator::class)->normalize($spec, ['form_code_prefix' => null]))->toBe($spec);
});

it('gives a fresh id to one too long to come back from the engine, and to one an earlier section or field has', function () {
    $long = str_repeat('x', StudioFormSpec::MAX_ID + 1);
    $field = fn (string $label, mixed $id) => ['id' => $id, 'type' => 'text', 'label' => $label, 'options' => [], 'check_digit' => null, 'width' => null];
    $section = fn (mixed $id, string $title, array $fields) => ['id' => $id, 'n' => null, 'title' => $title, 'rows' => [$fields]];
    $model = ['title' => 'בקשה', 'sections' => [
        $section('s2', 'פרטי המבקש', [$field('שם', 'f1'), $field('כתובת', 'f1')]),
        $section($long, 'פרטי בנק', [$field('שם הבנק', $long)]),
        $section('s2', 'הצהרה', [$field('תאריך', 'f3')]),
        $section(str_repeat('y', StudioFormSpec::MAX_ID), 'אישור', [$field('חתימה', 7)]),
    ]];

    $spec = app(StudioFormGenerator::class)->normalize($model, ['form_code_prefix' => null]);
    $ids = array_column($spec['sections'], 'id');
    $fields = array_map(fn (array $section) => array_column($section['rows'][0], 'id'), $spec['sections']);

    // The first keeps its own; a long one and a repeat get the next free; one of exactly the most kept.
    expect($ids)->toBe(['s2', 's1', 's3', str_repeat('y', StudioFormSpec::MAX_ID)])
        ->and($fields)->toBe([['f1', 'f2'], ['f4'], ['f3'], ['f5']])
        ->and(array_unique(array_merge(...$fields)))->toHaveCount(5)
        // Given once, kept: a spec read again, or changed by an op, keeps them.
        ->and(StudioFormSpec::withIds($spec))->toBe($spec)
        ->and(StudioFormSpec::apply($spec, [['op' => 'update_section', 'section' => 's3', 'title' => 'הצהרת המבקש']])['spec']['sections'][2])
        ->toMatchArray(['id' => 's3', 'title' => 'הצהרת המבקש']);
});

it('adds the bank section and leaves everything else exactly as it was', function () {
    $before = hybridSpec('t1');
    $bank = collect(json_decode(file_get_contents(base_path('tests/fixtures/studio-form-hybrid-t2.json')), true)['sections'])->firstWhere('title', 'פרטי בנק');

    $after = StudioFormSpec::apply($before, [['op' => 'add_section', 'title' => 'פרטי בנק', 'rows' => $bank['rows'], 'after' => 's2']]);
    $spec = app(StudioFormGenerator::class)->normalize($after['spec'], ['form_code_prefix' => null]);

    // The sections, in order: the bank details third, with ids of their own.
    expect(array_column($spec['sections'], 'title'))->toBe(['פרטי העובד', 'ימים מבוקשים לעבודה מרחוק', 'פרטי בנק', 'אישור ממונה ישיר', 'אישור מנהל אגף'])
        ->and(array_column($spec['sections'], 'n'))->toBe([1, 2, 3, 4, 5])
        ->and($spec['sections'][2]['id'])->toBe('s5')
        ->and(collect($spec['sections'][2]['rows'])->flatten(1)->pluck('label')->all())->toBe(['שם הבנק', 'מספר הבנק', 'מספר הסניף', 'מספר החשבון', 'שם בעל החשבון'])
        ->and(collect($spec['sections'][2]['rows'])->flatten(1)->pluck('id')->all())->toBe(['f23', 'f24', 'f25', 'f26', 'f27']);

    // Turn 2 is turn 1 plus the bank section, exactly: the sections it kept, the title, the signatures.
    expect(array_diff_key(sectionsById($spec), ['s5' => true]))->toBe(sectionsById($before))
        ->and(array_diff_key($spec, ['sections' => true]))->toBe(array_diff_key($before, ['sections' => true]))
        ->and(StudioFormSpec::reply($after['done'], $after['skipped']))->toBe('הוספנו סעיף 3 "פרטי בנק" (5 שדות). שאר הטופס לא השתנה.');
});

it('adds a field, renames one and removes a section, touching nothing else', function (array $op, string $reply, array $changed) {
    $before = hybridSpec('t1');
    $after = StudioFormSpec::apply($before, [$op]);
    $spec = app(StudioFormGenerator::class)->normalize($after['spec'], ['form_code_prefix' => null]);
    $untouched = array_diff_key(sectionsById($before), array_flip($changed));

    expect(array_intersect_key(sectionsById($spec), $untouched))->toBe($untouched)
        ->and(StudioFormSpec::reply($after['done'], $after['skipped']))->toBe($reply);
})->with([
    'add a field' => [
        ['op' => 'add_field', 'section' => 's1', 'after' => 'f1', 'same_row' => false, 'new_field' => ['type' => 'id_number', 'label' => 'מספר זהות', 'options' => [], 'check_digit' => true, 'width' => 'half']],
        'הוספנו את השדה "מספר זהות" לסעיף "פרטי העובד". שאר הטופס לא השתנה.',
        ['s1'],
    ],
    'rename a field' => [
        ['op' => 'update_field', 'field' => 'f13', 'changes' => ['label' => 'סיבת הבקשה', 'type' => null, 'options' => null, 'width' => null, 'check_digit' => null]],
        'שינינו את השדה "פירוט הבקשה" ל"סיבת הבקשה". שאר הטופס לא השתנה.',
        ['s2'],
    ],
    'remove a section' => [
        ['op' => 'remove_section', 'section' => 's4'],
        'הסרנו את הסעיף "אישור מנהל אגף". שאר הטופס לא השתנה.',
        ['s4'],
    ],
]);

it('says what it could not find, and changes nothing for it', function () {
    $before = hybridSpec('t1');
    $after = StudioFormSpec::apply($before, [['op' => 'remove_field', 'field' => 'f99'], ['op' => 'update_section', 'section' => 's9', 'title' => 'x']]);

    expect(sectionsById(app(StudioFormGenerator::class)->normalize($after['spec'], ['form_code_prefix' => null])))->toBe(sectionsById($before))
        ->and(StudioFormSpec::reply($after['done'], $after['skipped']))->toBe('לא מצאנו בטופס את השדה שהבקשה מדברת עליו. לא מצאנו בטופס את הסעיף שהבקשה מדברת עליו. הטופס לא השתנה.');
});

describe('a section its own signer signs', function () {
    $approvalForm = fn () => app(StudioFormGenerator::class)->normalize([
        'title' => 'בקשה לעבודה נוספת',
        'sections' => [
            ['n' => 1, 'title' => 'פרטי העובד', 'signer' => null, 'rows' => [[['type' => 'text', 'label' => 'שם מלא']]]],
            ['n' => 2, 'title' => 'אישור ממונה ישיר', 'signer' => 'ממונה ישיר', 'rows' => [[['type' => 'choice', 'label' => 'החלטה', 'options' => ['מאושר', 'לא מאושר']]], [['type' => 'textarea', 'label' => 'הערות']]]],
            ['n' => 3, 'title' => 'אישור מנהל אגף', 'signer' => 'מנהל אגף', 'rows' => [[['type' => 'choice', 'label' => 'החלטה', 'options' => ['מאושר', 'לא מאושר']]]]],
        ],
        'signatures' => [['role' => 'המבקש'], ['role' => 'ממונה ישיר']],
    ], ['form_code_prefix' => null]);

    it('keeps who signs each section, and the closing signatures only for the rest', function () use ($approvalForm) {
        $spec = $approvalForm();

        expect(array_column($spec['sections'], 'signer', 'title'))->toBe(['אישור ממונה ישיר' => 'ממונה ישיר', 'אישור מנהל אגף' => 'מנהל אגף'])
            ->and(array_key_exists('signer', $spec['sections'][0]))->toBeFalse()
            ->and($spec['signatures'])->toBe([['role' => 'המבקש']])
            ->and(json_decode(StudioFormSpec::describe($spec), true)['sections'][1]['signer'])->toBe('ממונה ישיר');
    });

    it('sets and clears a section\'s signer by op, and adds a section with one', function () use ($approvalForm) {
        $spec = $approvalForm();
        $op = fn (array $fields) => array_merge(['op' => null, 'section' => null, 'field' => null, 'after' => null, 'same_row' => null, 'title' => null, 'rows' => null,
            'new_field' => null, 'changes' => null, 'key' => null, 'value' => null, 'roles' => null, 'signer' => null], $fields);

        $cleared = StudioFormSpec::apply($spec, [$op(['op' => 'set_signer', 'section' => 's3', 'signer' => null])]);
        $set = StudioFormSpec::apply($cleared['spec'], [$op(['op' => 'set_signer', 'section' => 's3', 'signer' => 'סגן מנהל אגף'])]);
        $added = StudioFormSpec::apply($spec, [$op(['op' => 'add_section', 'title' => 'לשימוש המשרד', 'signer' => 'פקיד הסניף', 'rows' => [[['type' => 'date', 'label' => 'תאריך קבלה', 'options' => [], 'check_digit' => null, 'width' => null]]]])]);

        expect(array_key_exists('signer', collect($cleared['spec']['sections'])->firstWhere('id', 's3')))->toBeFalse()
            ->and($cleared['done'])->toBe(['הסעיף "אישור מנהל אגף" ייחתם עם שאר החתימות.'])
            // Signed with the rest, it prints before the approval that still has its signer.
            ->and(array_column($cleared['spec']['sections'], 'id'))->toBe(['s1', 's3', 's2'])
            ->and(collect($set['spec']['sections'])->firstWhere('id', 's3'))->toMatchArray(['title' => 'אישור מנהל אגף', 'signer' => 'סגן מנהל אגף'])
            ->and($set['done'])->toBe(['הסעיף "אישור מנהל אגף" ייחתם בידי "סגן מנהל אגף".'])
            ->and(end($added['spec']['sections']))->toMatchArray(['title' => 'לשימוש המשרד', 'signer' => 'פקיד הסניף'])
            ->and(array_diff_key(sectionsById($cleared['spec']), ['s3' => true]))->toBe(array_diff_key(sectionsById($spec), ['s3' => true]));
    });

    it('draws every signer at the end for an engine that does not close a section with its row, as forms were drawn before', function () use ($approvalForm) {
        $folded = StudioFormSpec::withSignersAtTheEnd($approvalForm());

        expect($folded['signatures'])->toBe([['role' => 'המבקש'], ['role' => 'ממונה ישיר'], ['role' => 'מנהל אגף']])
            ->and(array_filter(array_column($folded['sections'], 'signer')))->toBe([])
            // A spec with no signer is drawn exactly as before.
            ->and(StudioFormSpec::withSignersAtTheEnd(hybridSpec('t1')))->toBe(hybridSpec('t1'));
    });

    it('puts the approvals after every other section whatever order the model wrote, numbered as they print', function () {
        $spec = app(StudioFormGenerator::class)->normalize([
            'title' => 'בקשה לעבודה נוספת',
            'sections' => [
                ['n' => 1, 'title' => 'פרטי העובד', 'signer' => null, 'rows' => [[['type' => 'text', 'label' => 'שם מלא']]]],
                ['n' => 2, 'title' => 'אישור ממונה ישיר', 'signer' => 'ממונה ישיר', 'rows' => [[['type' => 'textarea', 'label' => 'הערות']]]],
                ['n' => 3, 'title' => 'פרטי הבקשה', 'signer' => null, 'rows' => [[['type' => 'textarea', 'label' => 'פירוט הבקשה']]]],
                ['n' => 4, 'title' => 'אישור מנהל אגף', 'signer' => 'מנהל אגף', 'rows' => [[['type' => 'textarea', 'label' => 'הערות']]]],
            ],
            'signatures' => [['role' => 'המבקש']],
        ], ['form_code_prefix' => null]);

        expect(array_column($spec['sections'], 'title'))->toBe(['פרטי העובד', 'פרטי הבקשה', 'אישור ממונה ישיר', 'אישור מנהל אגף'])
            ->and(array_column($spec['sections'], 'n'))->toBe([1, 2, 3, 4])
            ->and(app(StudioFormGenerator::class)->normalize($spec, ['form_code_prefix' => null]))->toBe($spec)
            // A form with no approval keeps the order it was written in.
            ->and(array_column(hybridSpec('t1')['sections'], 'title'))->toBe(['פרטי העובד', 'ימים מבוקשים לעבודה מרחוק', 'אישור ממונה ישיר', 'אישור מנהל אגף']);
    });

    it('adds the bank details before the approvals of the hybrid-work form, wherever the model put them, and says the number they print with', function (?string $after) {
        // The hybrid-work form as a new form is made now: each approval with its own signer.
        $raw = json_decode(file_get_contents(base_path('tests/fixtures/studio-form-hybrid-t1.json')), true);
        $raw['sections'][2]['signer'] = 'ממונה ישיר';
        $raw['sections'][3]['signer'] = 'מנהל אגף';
        $before = app(StudioFormGenerator::class)->normalize($raw, ['form_code_prefix' => null]);
        $bank = collect(json_decode(file_get_contents(base_path('tests/fixtures/studio-form-hybrid-t2.json')), true)['sections'])->firstWhere('title', 'פרטי בנק');

        $applied = StudioFormSpec::apply($before, [['op' => 'add_section', 'title' => 'פרטי בנק', 'rows' => $bank['rows'], 'after' => $after]]);
        $spec = app(StudioFormGenerator::class)->normalize($applied['spec'], ['form_code_prefix' => null]);

        expect(array_column($before['sections'], 'signer', 'id'))->toBe(['s3' => 'ממונה ישיר', 's4' => 'מנהל אגף'])
            ->and(array_column($spec['sections'], 'title'))->toBe(['פרטי העובד', 'ימים מבוקשים לעבודה מרחוק', 'פרטי בנק', 'אישור ממונה ישיר', 'אישור מנהל אגף'])
            ->and(array_column($spec['sections'], 'n'))->toBe([1, 2, 3, 4, 5])
            ->and(array_column($spec['sections'], 'id'))->toBe(['s1', 's2', 's5', 's3', 's4'])
            ->and(array_column($spec['sections'], 'signer', 'id'))->toBe(['s3' => 'ממונה ישיר', 's4' => 'מנהל אגף'])
            ->and($spec['signatures'])->toBe([['role' => 'המבקש']])
            // Everything else exactly as it was.
            ->and(array_diff_key(sectionsById($spec), ['s5' => true]))->toBe(sectionsById($before))
            ->and(array_diff_key($spec, ['sections' => true]))->toBe(array_diff_key($before, ['sections' => true]))
            ->and(StudioFormSpec::reply($applied['done'], $applied['skipped']))->toBe('הוספנו סעיף 3 "פרטי בנק" (5 שדות). שאר הטופס לא השתנה.');
    })->with([
        'after the last approval' => ['s4'],
        'at the end' => [null],
        'between the approvals' => ['s3'],
        'after the applicant\'s sections' => ['s2'],
    ]);

    it('keeps a section moved past the approvals before them, and says the place it prints in', function () {
        $raw = json_decode(file_get_contents(base_path('tests/fixtures/studio-form-hybrid-t1.json')), true);
        $raw['sections'][2]['signer'] = 'ממונה ישיר';
        $raw['sections'][3]['signer'] = 'מנהל אגף';
        $before = app(StudioFormGenerator::class)->normalize($raw, ['form_code_prefix' => null]);

        $moved = StudioFormSpec::apply($before, [['op' => 'move_section', 'section' => 's1', 'after' => 's4']]);

        expect(array_column($moved['spec']['sections'], 'id'))->toBe(['s2', 's1', 's3', 's4'])
            ->and(array_column($moved['spec']['sections'], 'n'))->toBe([1, 2, 3, 4])
            ->and($moved['done'])->toBe(['העברנו את הסעיף "פרטי העובד" למקום 2.']);
    });
});
