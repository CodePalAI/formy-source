<?php

use App\Models\Studio\StudioTemplate;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;

/*
 * R4 #6: a Word template read for what it is. BTL's «דף עזר לפקיד» (October
 * 20) was a full form of its own - a header, a checklist and a footer table
 * - and the analysis suggested a zero-height strip at the bottom of page 2,
 * said nothing, and the form went into the checklist. A full form now asks
 * the person to mark where the content goes; a region never has no height;
 * every warning is said in Hebrew with its next step; and the person marks
 * what each part is.
 */

/** The clerk's sheet as engine 0.5.3.5 read it (October 20, production), its checklist cut short. */
function clerkSheet(): array
{
    $line = fn (string $id, float $y, float $h = 0.0189, string $kind = 'fixed_text') => ['id' => $id, 'kind' => $kind, 'page' => 1, 'box' => ['x' => 0.1509, 'y' => $y, 'w' => 0.6982, 'h' => $h]];
    $point = fn (string $id, int $page, float $y) => ['id' => $id, 'kind' => 'paragraph', 'page' => $page, 'box' => ['x' => 0.1509, 'y' => $y, 'w' => 0.6982, 'h' => 0.006]];

    return [
        'engine_version' => '0.5.3.5', 'format' => 'docx', 'page_count' => 2, 'page_size' => 'A4',
        'page' => ['width_pt' => 595.3, 'height_pt' => 841.9],
        'pages' => [
            ['page' => 1, 'width' => 909, 'height' => 1286, 'png_b64' => base64_encode(StudioFakes::png())],
            ['page' => 2, 'width' => 909, 'height' => 1286, 'png_b64' => base64_encode(StudioFakes::png())],
        ],
        'parts' => [
            ['id' => 'header', 'kind' => 'header', 'page' => 1, 'box' => ['x' => 0.1509, 'y' => 0.0421, 'w' => 0.6982, 'h' => 0.0434]],
            ['id' => 'footer', 'kind' => 'footer', 'page' => 1, 'box' => ['x' => 0.1509, 'y' => 0.9436, 'w' => 0.6982, 'h' => 0.0143]],
            // As the engine names them: the same ids on every page.
            ['id' => 'header', 'kind' => 'header', 'page' => 2, 'box' => ['x' => 0.1509, 'y' => 0.0421, 'w' => 0.6982, 'h' => 0.0434]],
            ['id' => 'footer', 'kind' => 'footer', 'page' => 2, 'box' => ['x' => 0.1509, 'y' => 0.9436, 'w' => 0.6982, 'h' => 0.0143]],
            $line('b4', 0.1954, 0.0176, 'title'),
            $line('b6', 0.2282, 0.0176, 'title'),
            $line('b7', 0.2446), $line('b8', 0.2624), $line('b9', 0.2801), $line('b10', 0.2979), $line('b11', 0.3157),
            $line('b12', 0.3334, 0.0367), $line('b13', 0.3689),
            $line('b16', 0.4207, 0.0176), $line('b17', 0.4371, 0.034), $line('b18', 0.4699, 0.0176), $line('b19', 0.4863, 0.034),
            $line('b20', 0.5191, 0.0176), $line('b21', 0.5355, 0.0339), $line('b22', 0.5682, 0.034), $line('b23', 0.601, 0.034),
            $line('b24', 0.6338, 0.0176), $line('b25', 0.6502, 0.0176), $line('b28', 0.6994, 0.0176), $line('b29', 0.7158),
            $line('b30', 0.7336), $line('b31', 0.7513), $line('b32', 0.7691, 0.1911),
            ['id' => 'b33', 'kind' => 'fixed_text', 'page' => 2, 'box' => ['x' => 0.1509, 'y' => 0.1298, 'w' => 0.6982, 'h' => 0.0285]],
        ],
        'insert_points' => [$point('b7:before', 1, 0.2416), $point('b8:before', 1, 0.2594), $point('b33:before', 2, 0.1268), $point('end', 2, 0.9572)],
        'suggested_insert_at' => 'end',
        'suggested_region' => ['page' => 2, 'box' => ['x' => 0.1509, 'y' => 0.9572, 'w' => 0.6982, 'h' => 0.006]],
        'has_declaration' => false, 'has_signatures' => false,
        'warnings' => [],
    ];
}

/** A letterhead: a header and a footer, a date line, and nothing in between. */
function letterhead(array $overrides = []): array
{
    return array_replace([
        'engine_version' => '0.5.3.5', 'format' => 'docx', 'page_count' => 1, 'page_size' => 'A4',
        'page' => ['width_pt' => 595.3, 'height_pt' => 841.9],
        'pages' => [['page' => 1, 'width' => 909, 'height' => 1286, 'png_b64' => base64_encode(StudioFakes::png())]],
        'parts' => [
            ['id' => 'hdr', 'kind' => 'header', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.03, 'w' => 0.8, 'h' => 0.1]],
            ['id' => 'ftr', 'kind' => 'footer', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.92, 'w' => 0.8, 'h' => 0.05]],
            ['id' => 'b1', 'kind' => 'fixed_text', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.15, 'w' => 0.8, 'h' => 0.02]],
            ['id' => 'b2', 'kind' => 'signatures', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.8, 'w' => 0.8, 'h' => 0.08]],
        ],
        'insert_points' => [
            ['id' => 'b2:before', 'kind' => 'paragraph', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.8, 'w' => 0.8, 'h' => 0.006]],
            ['id' => 'end', 'kind' => 'body_end', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.9572, 'w' => 0.8, 'h' => 0.006]],
        ],
        'suggested_insert_at' => 'end',
        'suggested_region' => ['page' => 1, 'box' => ['x' => 0.1, 'y' => 0.9572, 'w' => 0.8, 'h' => 0.006]],
        'has_declaration' => false, 'has_signatures' => true,
        'warnings' => [],
    ], $overrides);
}

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    $this->analysis = clerkSheet();
    $this->generated = [];
    $this->drawnWarnings = [];
    StudioFakes::engine([
        'healthz' => ['status' => 'ok', 'engine_version' => '0.5.3.5+abc'],
        'template/analyze' => fn () => $this->analysis,
        'generate' => function (Request $request) {
            $this->generated[] = $request->data();

            return [
                'engine_version' => '0.5.3.5',
                'docx_b64' => base64_encode(DocumentFixtures::docx('טופס לדוגמה')),
                'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)),
                'page_count' => 1,
                'previews' => [['page' => 1, 'width' => 662, 'height' => 935, 'png_b64' => base64_encode(StudioFakes::png())]],
                'warnings' => $this->drawnWarnings,
            ];
        },
    ]);
    Cache::forget('studio:docs-engine-version');
    [$this->user, $this->workspace] = StudioFakes::actingMember();
    $this->upload = function () {
        $id = $this->post(route('studio.templates.word', $this->workspace), [
            'file' => UploadedFile::fake()->createWithContent('דף עזר לפקיד.docx', DocumentFixtures::docx('רשימת מסמכים', 'תעודת לידה', 'אפוסטיל')),
        ], ['Accept' => 'application/json'])->assertStatus(202)->json('template.id');

        return $id;
    };
    $this->show = fn (string $id) => $this->getJson(route('studio.templates.show', [$this->workspace, $id]))->assertOk()->json('template');
});

it('reads a full form as one, asks the person to mark where the content goes, and never offers a strip with no height', function () {
    $template = ($this->show)(($this->upload)());

    expect($template['layout'])->toBe('full_form')
        ->and($template['suggested_region'])->toBeNull()
        ->and(collect($template['warnings'])->firstWhere('code', 'full_form'))->toMatchArray([
            'text_he' => 'זה טופס שלם ולא נייר מכתבים. הכותרות העליונה והתחתונה שלו יישמרו. סמנו על העמוד איפה ייכנס הטופס החדש.',
            'part_id' => null, 'action' => 'mark_region',
        ])
        // No line of its own is the frame's: none repeats on another page (the checklist's last
        // item first on page 2, the contact table above the footer, its title under the header).
        ->and(collect($template['warnings'])->pluck('code')->intersect(['header_outside', 'footer_inside_body'])->all())->toBe([]);
});

it('says a region marked inside the template\'s checklist would split it, and refuses one with no height', function () {
    $id = ($this->upload)();

    // As the demo: between the checklist's heading and its first item.
    $marked = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['part_id' => 'b8']])->assertOk()->json('template');
    expect(collect($marked['warnings'])->firstWhere('code', 'region_in_list'))->toMatchArray(['part_id' => 'b8', 'action' => 'mark_region'])
        ->and(collect($marked['warnings'])->pluck('code'))->not->toContain('full_form');

    $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['page' => 2, 'box' => ['x' => 0.15, 'y' => 0.5, 'w' => 0.7, 'h' => 0.01]]])
        ->assertStatus(422)->assertJsonPath('errors.content_region.0', trans('studio.template.region_too_small'));
    expect(trans('studio.template.region_too_small', [], 'he'))->toBe('האזור שסימנתם צר מדי. סמנו אזור גבוה יותר.');

    // The empty half of page 2: no warning about the region.
    $clear = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['page' => 2, 'box' => ['x' => 0.15, 'y' => 0.3, 'w' => 0.7, 'h' => 0.4]]])->assertOk()->json('template');
    expect(collect($clear['warnings'])->pluck('code')->intersect(['region_in_list', 'region_on_footer', 'full_form'])->all())->toBe([]);

    $onFooter = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['page' => 2, 'box' => ['x' => 0.15, 'y' => 0.8, 'w' => 0.7, 'h' => 0.18]]])->assertOk()->json('template');
    expect(collect($onFooter['warnings'])->firstWhere('code', 'region_on_footer'))->toMatchArray([
        'text_he' => 'האזור שסימנתם עולה על הכותרת התחתונה. סמנו אזור מעליה.', 'part_id' => null, 'action' => 'mark_region', 'level' => 'warning',
    ]);

    $onHeader = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['page' => 2, 'box' => ['x' => 0.15, 'y' => 0.02, 'w' => 0.7, 'h' => 0.3]]])->assertOk()->json('template');
    expect(collect($onHeader['warnings'])->firstWhere('code', 'region_on_header'))->toMatchArray([
        'text_he' => 'האזור שסימנתם עולה על הכותרת העליונה. סמנו אזור מתחתיה.', 'part_id' => null, 'action' => 'mark_region', 'level' => 'warning',
    ])
        ->and(collect($onHeader['warnings'])->pluck('code'))->not->toContain('region_on_footer');
});

it('offers the room where a letterhead\'s content goes, and asks the person to mark it when there is none', function () {
    $this->analysis = letterhead(['suggested_insert_at' => 'b2:before']);
    $template = ($this->show)(($this->upload)());

    // Before the template's own signatures, under its date line.
    expect($template['layout'])->toBe('letterhead')
        ->and($template['suggested_region'])->toBe(['page' => 1, 'box' => ['x' => 0.1, 'y' => 0.175, 'w' => 0.8, 'h' => 0.62]])
        ->and(collect($template['warnings'])->pluck('code')->all())->not->toContain('no_region');

    // The engine's place on the footer's edge, with no room above it: the person marks it.
    $this->analysis = letterhead(['parts' => [...letterhead()['parts'], ['id' => 'b3', 'kind' => 'fixed_text', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.885, 'w' => 0.8, 'h' => 0.03]]]]);
    $template = ($this->show)(($this->upload)());
    expect($template['suggested_region'])->toBeNull()
        ->and(collect($template['warnings'])->firstWhere('code', 'no_region'))->toMatchArray(['action' => 'mark_region']);
});

it('keeps what the person marks each part, and the form brings what the template no longer has', function () {
    $this->analysis = letterhead(['suggested_insert_at' => 'b2:before']);
    // An engine that applies the roles a person gives (roles_from): its own signature block made text is.
    Cache::put('studio:docs-engine-version', (string) config('studio.templates.roles_from'), now()->addMinutes(5));
    $id = ($this->upload)();

    // The signatures block is not one: the form brings its own.
    $marked = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['parts' => [['id' => 'b2', 'kind' => 'fixed_text'], ['id' => 'b1', 'kind' => 'declaration']]])
        ->assertOk()->json('template');
    $parts = collect($marked['parts'])->keyBy('id');
    expect($parts['b2'])->toMatchArray(['kind' => 'fixed_text', 'engine_kind' => 'signatures', 'kind_source' => 'person', 'applied' => true, 'label_he' => 'טקסט קבוע'])
        ->and($parts['b1'])->toMatchArray(['kind' => 'declaration', 'engine_kind' => 'fixed_text', 'kind_source' => 'person'])
        ->and($parts['hdr'])->toMatchArray(['kind_source' => 'engine']);

    $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
    $spec = end($this->generated)['spec'];
    expect($spec['signatures'])->not->toBe([])
        ->and($spec['declaration'])->toBeNull()
        ->and(end($this->generated)['roles'])->toBe(['b1' => 'declaration', 'b2' => 'fixed_text']);

    // Back to what the engine said.
    $reset = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['parts' => [['id' => 'b2', 'kind' => 'signatures'], ['id' => 'b1', 'kind' => 'fixed_text']]])->assertOk()->json('template');
    expect(collect($reset['parts'])->pluck('kind_source')->unique()->all())->toBe(['engine']);
    $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
    expect(end($this->generated)['spec']['signatures'])->toBe([]);

    $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['parts' => [['id' => 'nope', 'kind' => 'header']]])
        ->assertStatus(422)->assertJsonPath('errors.parts.0', trans('studio.template.part_not_found'));
    $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['parts' => [['id' => 'b1', 'kind' => 'stamp']]])->assertStatus(422);
});

it('says a page count typed as text once, however many pages print it', function () {
    $this->analysis = ['warnings' => ['static_page_count: עמוד 1 מתוך 3', 'static_page_count: עמוד 2 מתוך 3', 'static_page_count: עמוד 3 מתוך 3']] + letterhead();
    $template = ($this->show)(($this->upload)());
    $said = 'בתבנית כתוב "עמוד 1 מתוך 3" כטקסט קבוע, ולכן הוא לא יתעדכן בטופס חדש. כדאי להחליף אותו בשדה מספור עמודים ב-Word.';

    expect(collect($template['warnings'])->where('code', 'static_page_count')->values()->all())->toBe([[
        'code' => 'static_page_count', 'text_he' => $said, 'part_id' => null, 'action' => 'none', 'level' => 'warning',
    ]])
        ->and($template['notes_he'])->toBe([$said]);
});

it('offers and takes only the kinds that do something to a part, and says plainly a mark that no longer does', function () {
    $this->analysis = letterhead(['suggested_insert_at' => 'b2:before']);
    $id = ($this->upload)();
    $mark = fn (array $parts) => $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['parts' => $parts]);

    // Before the engine leaves a block out, a block is offered only what the API does with it, and nothing else is taken.
    $template = ($this->show)($id);
    expect($template['part_kinds_applied'])->toBeFalse()
        ->and(collect($template['parts'])->firstWhere('id', 'b1')['roles'])->toBe(['declaration', 'signatures', 'fixed_text']);
    $mark([['id' => 'b1', 'kind' => 'ignore']])->assertStatus(422)->assertJsonPath('errors.parts.0', trans('studio.template.kind_not_offered'));
    expect(trans('studio.template.kind_not_offered', [], 'he'))->toBe('אי אפשר לסמן כך את החלק הזה. רעננו את הדף ובחרו אחד מהתפקידים שמוצעים לו.');

    // The Word file's own header and footer stay as they are: offered nothing, and refused.
    expect(collect($template['parts'])->firstWhere('id', 'hdr')['roles'])->toBe([]);
    $mark([['id' => 'hdr', 'kind' => 'ignore']])->assertStatus(422)->assertJsonPath('errors.parts.0', trans('studio.template.frame_fixed'));
    expect(trans('studio.template.frame_fixed', [], 'he'))->toBe('הכותרות העליונה והתחתונה של קובץ ה-Word נשמרות בכל טופס כמו שהן, ואי אפשר לשנות אותן כאן.');

    // An engine that leaves a block out: offered, applied, and sent; made the footer only once the
    // engine moves it there over nothing of the frame's own.
    config(['studio.templates.part_kinds_from' => '0.5.3.5']);
    $mark([['id' => 'b1', 'kind' => 'ignore']])->assertOk();
    $mark([['id' => 'b2', 'kind' => 'footer']])->assertStatus(422);
    $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
    expect(end($this->generated))->toMatchArray(['remove_blocks' => ['b1']])
        ->and(end($this->generated))->not->toHaveKey('footer_blocks');

    config(['studio.templates.frame_moves_from' => '0.5.3.5']);
    expect(collect(($this->show)($id)['parts'])->firstWhere('id', 'b2')['roles'])->toBe(['header', 'footer', 'declaration', 'signatures', 'fixed_text', 'ignore']);
    $mark([['id' => 'b2', 'kind' => 'footer']])->assertOk();
    $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
    expect(end($this->generated))->toMatchArray(['remove_blocks' => ['b1'], 'footer_blocks' => ['b2']]);

    // The engine no longer does it (rolled back): the marks are kept, said plainly, with the way on, and never sent.
    config(['studio.templates.part_kinds_from' => null, 'studio.templates.frame_moves_from' => null]);
    $stale = ($this->show)($id);
    expect(collect($stale['parts'])->firstWhere('id', 'b1')['applied'])->toBeFalse()
        ->and(collect($stale['warnings'])->where('code', 'part_not_applied')->values()->all())->toBe([[
            'code' => 'part_not_applied',
            'text_he' => 'הסימונים של 2 חלקים לא ישפיעו על הטפסים. אפשר לסמן אותם אחרת.',
            'part_id' => null,
            'action' => 'pick_part',
            'level' => 'warning',
            'part_ids' => ['b1', 'b2'],
        ]]);
    $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
    expect(end($this->generated))->not->toHaveKey('remove_blocks')->not->toHaveKey('footer_blocks');

    // One taken back to what the engine read: the other said on its own.
    $one = $mark([['id' => 'b2', 'kind' => 'signatures']])->assertOk()->json('template');
    expect(collect($one['warnings'])->firstWhere('code', 'part_not_applied'))->toMatchArray([
        'text_he' => 'הסימון של החלק הזה לא ישפיע על הטפסים. אפשר לסמן אותו אחרת.',
        'part_id' => 'b1',
        'action' => 'pick_part',
    ]);
});

it('says what the engine reported drawing a sample, in Hebrew with its next step, on the sample and the template', function () {
    $this->analysis = letterhead(['suggested_insert_at' => 'b2:before', 'warnings' => ['something_new: it happened']]);
    $this->drawnWarnings = ['form_code_not_placed: the template\'s own header and footer are kept as they are', 'signatures_in_template: kept'];
    $id = ($this->upload)();

    $sample = $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk()->json();
    $codes = collect($sample['warnings'])->keyBy('code');
    // Said quietly: nothing to do about it.
    expect($codes['form_code_not_placed'])->toMatchArray([
        'text_he' => 'מספר הטופס לא יודפס בטפסים מהתבנית הזו, כי בכותרת של הקובץ אין לו מקום.',
        'action' => 'none',
        'level' => 'info',
    ])
        ->and($codes['signatures_in_template']['level'])->toBe('warning')
        ->and($codes['signatures_in_template'])->toMatchArray(['part_id' => 'b2', 'action' => 'pick_part'])
        // One the API does not explain is said plainly, never in the engine's words.
        ->and($codes['engine']['text_he'])->toBe('יש בתבנית פרט שלא הצלחנו לקרוא עד הסוף. כדאי לבדוק את הדוגמה לפני שיוצרים טפסים.');

    // Kept for the template's card.
    expect(collect(($this->show)($id)['warnings'])->pluck('code')->all())->toContain('form_code_not_placed', 'signatures_in_template');
    expect(StudioTemplate::findOrFail($id)->analysis['sample_warnings'])->toBe($this->drawnWarnings);
});

it('keeps a part the person marked while a sample was drawing, and keeps no warning from the template as it was', function () {
    $this->analysis = letterhead(['suggested_insert_at' => 'b2:before']);
    $this->drawnWarnings = ['signatures_in_template: kept'];
    $id = ($this->upload)();
    StudioFakes::engine(['generate' => function (Request $request) use ($id) {
        // The editor saves a mark while the engine draws (up to 45 s).
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['parts' => [['id' => 'b2', 'kind' => 'fixed_text']]])->assertOk();

        return [
            'engine_version' => '0.5.3.5', 'docx_b64' => base64_encode(DocumentFixtures::docx('טופס לדוגמה')), 'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)),
            'page_count' => 1, 'previews' => [['page' => 1, 'width' => 662, 'height' => 935, 'png_b64' => base64_encode(StudioFakes::png())]],
            'warnings' => $this->drawnWarnings,
        ];
    }]);

    $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();

    $template = StudioTemplate::findOrFail($id);
    expect(collect(($this->show)($id)['parts'])->firstWhere('id', 'b2'))->toMatchArray(['kind' => 'fixed_text', 'kind_source' => 'person'])
        ->and($template->analysis)->not->toHaveKey('sample_warnings');
});

/** The clerk's sheet as engine 0.5.3.6 reads it: a full form, its checklist one list, its contact table out of the body. */
function clerkSheetRead(): array
{
    $sheet = clerkSheet();
    $sheet['engine_version'] = '0.5.3.6';
    $sheet['document_kind'] = 'full_form';
    $sheet['body_area'] = ['page' => 1, 'box' => ['x' => 0.1509, 'y' => 0.0855, 'w' => 0.6982, 'h' => 0.8581]];
    foreach ($sheet['parts'] as $index => $part) {
        if (in_array($part['id'], ['b7', 'b8', 'b9', 'b10', 'b11', 'b12', 'b13'], true)) {
            $sheet['parts'][$index] += ['block_kind' => 'paragraph', 'group' => 'g7', 'group_kind' => 'checklist'];
        }
        if ($part['id'] === 'b32') {
            $sheet['parts'][$index]['box']['h'] = 0.0199;
            $sheet['parts'][$index]['block_kind'] = 'table';
        }
    }
    $sheet['suggested_region'] = ['page' => 2, 'box' => ['x' => 0.1509, 'y' => 0.1633, 'w' => 0.6982, 'h' => 0.7703]];

    return $sheet;
}

describe('engine 0.5.3.6', function () {
    beforeEach(function () {
        Cache::put('studio:docs-engine-version', '0.5.3.6', now()->addMinutes(5));
    });

    it('reads a template as the engine does: its kind, its body, each list whole, and the room there is', function () {
        $this->analysis = clerkSheetRead();
        $id = ($this->upload)();
        $template = ($this->show)($id);

        // A form of its own: no place offered, though the engine has one after it (page 2's blank).
        expect($template['layout'])->toBe('full_form')
            ->and($template['suggested_region'])->toBeNull()
            ->and($template['body_area'])->toBe(['page' => 1, 'box' => ['x' => 0.1509, 'y' => 0.0855, 'w' => 0.6982, 'h' => 0.8581]])
            ->and(collect($template['parts'])->firstWhere('id', 'b8'))->toMatchArray(['block_kind' => 'paragraph', 'group' => 'g7', 'group_kind' => 'checklist'])
            ->and(collect($template['parts'])->firstWhere('id', 'b4'))->toMatchArray(['block_kind' => null, 'group' => null, 'group_kind' => null])
            // A body block may be left out now; made the header or the footer only once the engine
            // moves it there over nothing of the frame's own. The file's own header stays as it is.
            ->and($template['part_kinds_applied'])->toBeTrue()
            ->and(collect($template['parts'])->firstWhere('id', 'b8')['roles'])->toBe(['declaration', 'signatures', 'fixed_text', 'ignore'])
            ->and(collect($template['parts'])->firstWhere('id', 'header')['roles'])->toBe([])
            ->and(collect($template['warnings'])->firstWhere('code', 'full_form'))->toMatchArray(['action' => 'mark_region'])
            // The contact table ends above the footer now.
            ->and(collect($template['warnings'])->pluck('code'))->not->toContain('footer_inside_body');

        // Inside the checklist, as the engine groups it.
        $inList = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['part_id' => 'b8']])->assertOk()->json('template');
        expect(collect($inList['warnings'])->firstWhere('code', 'region_in_list'))->toMatchArray(['part_id' => 'b8', 'action' => 'mark_region']);

        // Between two lines that touch but are no list of the engine's: nothing split.
        $between = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['part_id' => 'b18']])->assertOk()->json('template');
        expect(collect($between['warnings'])->pluck('code'))->not->toContain('region_in_list');
    });

    it('says which blocks are the letterhead\'s at the top of the body (0.5.3.9)', function () {
        $this->analysis = letterhead(['engine_version' => '0.5.3.9', 'document_kind' => 'letterhead']);
        $this->analysis['parts'][2]['letterhead'] = true;
        $parts = collect(($this->show)(($this->upload)())['parts'])->keyBy('id');

        expect($parts['b1']['letterhead'])->toBeTrue()
            ->and($parts['b2']['letterhead'])->toBeFalse()
            ->and($parts['hdr']['letterhead'])->toBeFalse();
    });

    it('offers the next page when the first is full, and says so', function () {
        $this->analysis = letterhead([
            'engine_version' => '0.5.3.6', 'document_kind' => 'letterhead',
            'suggested_region' => ['page' => 2, 'new_page' => true, 'box' => ['x' => 0.1, 'y' => 0.14, 'w' => 0.8, 'h' => 0.77]],
        ]);
        $template = ($this->show)(($this->upload)());

        expect($template['layout'])->toBe('letterhead')
            ->and($template['suggested_region'])->toBe(['page' => 2, 'box' => ['x' => 0.1, 'y' => 0.14, 'w' => 0.8, 'h' => 0.77], 'new_page' => true])
            ->and(collect($template['warnings'])->pluck('code'))->not->toContain('no_region');
    });

    it('says quietly, once, that the form starts below a header that reaches over the body (0.5.3.8)', function () {
        Cache::put('studio:docs-engine-version', '0.5.3.8', now()->addMinutes(5));
        $this->analysis = ['warnings' => [
            'header_overlaps_body: header1.xml (2.0 cm below the top margin)',
            'header_overlaps_body: header2.xml (2.0 cm below the top margin)',
        ]] + letterhead(['engine_version' => '0.5.3.8', 'document_kind' => 'letterhead', 'suggested_insert_at' => 'b2:before']);
        // As 9826b598b says it: the pages after the first, and a form that starts under the boxes on page 1.
        $this->drawnWarnings = ['body_moved_below_header: header2.xml (pages after the first start 1.7 cm lower)', 'body_moved_below_header: page 1 (the form starts 1.3 cm lower)'];
        $id = ($this->upload)();
        $said = [
            'level' => 'info',
            'code' => 'header_overlaps_body',
            'text_he' => 'בעמודים שאחרי הראשון, הטופס מתחיל מתחת לכותרת העליונה של הקובץ, ולכן נכנס בהם קצת פחות.',
            'part_id' => null,
            'action' => 'none',
        ];

        // The template, and its sample: said once, quietly, never the plain line for something unexplained.
        $sample = collect($this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk()->json('warnings'));
        expect($sample->whereIn('code', ['header_overlaps_body', 'body_moved_below_header'])->values()->all())->toBe([$said])
            ->and($sample->pluck('code'))->not->toContain('engine')
            ->and(collect(($this->show)($id)['warnings'])->whereIn('code', ['header_overlaps_body', 'body_moved_below_header'])->values()->all())->toBe([$said]);

        // A form generated in it, which hears only that its body was put so: the same, quietly, once.
        expect(\App\Service\Studio\StudioTemplateReading::engineWarnings($this->drawnWarnings))->toBe([
            ['level' => 'info', 'code' => 'body_moved_below_header'] + array_diff_key($said, ['code' => true, 'level' => true]),
        ]);

        // And from 0.5.3.8 a body block may be made the header or the footer: its roles are all of them.
        expect(collect(($this->show)($id)['parts'])->firstWhere('id', 'b1')['roles'])->toBe(['header', 'footer', 'declaration', 'signatures', 'fixed_text', 'ignore']);
    });

    it('says of a part on page 1 that it starts below the header\'s boxes once what was above it is taken out (0.5.3.10)', function () {
        $warnings = [
            'header_overlaps_body: header1.xml (2.0 cm below the top margin)',
            'body_moved_below_header: header1.xml (pages after the first start 1.7 cm lower)',
            'body_moved_below_header: page 1 (b4 starts 1.7 cm lower, the blocks above it left out)',
        ];
        $pageOne = ['level' => 'info', 'code' => 'body_moved_below_header', 'text_he' => 'בעמוד הראשון, החלק הזה מתחיל מתחת לתיבות של הכותרת העליונה, כי מה שהיה מעליו הוסר.', 'part_id' => 'b4', 'action' => 'none'];

        // The header over the body said once; the part on page 1 said of itself, never folded into it.
        expect(\App\Service\Studio\StudioTemplateReading::engineWarnings($warnings, [['id' => 'b4']]))->toBe([
            ['level' => 'info', 'code' => 'header_overlaps_body', 'text_he' => 'בעמודים שאחרי הראשון, הטופס מתחיל מתחת לכותרת העליונה של הקובץ, ולכן נכנס בהם קצת פחות.', 'part_id' => null, 'action' => 'none'],
            $pageOne,
        ])
            // A drawn form, which knows no parts: the same line, of no part.
            ->and(\App\Service\Studio\StudioTemplateReading::engineWarnings(array_slice($warnings, 2)))->toBe([array_merge($pageOne, ['part_id' => null])])
            // The form itself below them on page 1: said of page 1, never as the pages after it, even on its own.
            ->and(\App\Service\Studio\StudioTemplateReading::engineWarnings(['body_moved_below_header: page 1 (the form starts 1.3 cm lower)']))->toBe([
                ['level' => 'info', 'code' => 'body_moved_below_header', 'text_he' => 'בעמוד הראשון, הטופס מתחיל מתחת לתיבות של הכותרת העליונה של הקובץ.', 'part_id' => null, 'action' => 'none'],
            ]);
    });

    it('says each of the engine\'s warnings in Hebrew with its next step, and sends the parts the person marked', function () {
        config(['studio.templates.frame_moves_from' => '0.5.3.6']);
        $this->analysis = ['warnings' => [
            // Drawn as real characters: nothing to say.
            'missing_glyphs: Wingdings 2 (10 characters, footer)',
            'missing_glyphs: Webdings (6 characters, body); 2 with no equivalent are left out of the preview and the PDF',
            // A text font with no such letter: left out of the preview and the PDF, kept in the Word file.
            'missing_glyphs: David (1 characters, body)',
            'form_code_no_place: no header or footer to put it in',
        ]] + clerkSheetRead();
        $this->drawnWarnings = [
            'insert_moved: b7:before -> b16:before (not inside a list)',
            'block_unknown: b99',
            'block_kept: b33 (section break)',
            'block_kept: b4 (no header)',
        ];
        $id = ($this->upload)();
        // A full form: drawn in only where the person marked the new form to go.
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => clerkSheetRead()['body_area']])->assertOk();
        $marked = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['parts' => [['id' => 'b4', 'kind' => 'header'], ['id' => 'b31', 'kind' => 'ignore']]])
            ->assertOk()->json('template');
        expect(collect($marked['parts'])->firstWhere('id', 'b4')['applied'])->toBeTrue()
            ->and(collect($marked['warnings'])->pluck('code'))->not->toContain('part_not_applied');

        $warnings = collect($this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk()->json('warnings'));
        expect(end($this->generated))->toMatchArray(['remove_blocks' => ['b31'], 'header_blocks' => ['b4']])
            ->and($warnings->where('code', 'missing_glyphs')->values()->all())->toBe([[
                'code' => 'missing_glyphs',
                'text_he' => 'בתבנית יש 2 סימנים מגופן סמלים (כמו Wingdings) שאין להם תו מקביל. הם לא יופיעו בתצוגה ובקובץ PDF (בקובץ Word הם נשארים).',
                'part_id' => null,
                'action' => 'none',
                'level' => 'warning',
            ], [
                'code' => 'missing_glyphs',
                'text_he' => 'בתבנית יש סימנים שהגופן שלה לא יודע להדפיס. הם לא יופיעו בתצוגה ובקובץ PDF (בקובץ Word הם נשארים).',
                'part_id' => null,
                'action' => 'none',
                'level' => 'warning',
            ]])
            // An engine candidate said it of every template: never said.
            ->and($warnings->pluck('code'))->not->toContain('form_code_no_place')
            ->and($warnings->firstWhere('code', 'insert_moved'))->toMatchArray([
                'text_he' => 'תוכן הטופס הוכנס אחרי הרשימה ולא באמצעה, כדי שהרשימה תישאר שלמה. אפשר לסמן מקום אחר.',
                'part_id' => 'b16',
                'action' => 'mark_region',
            ])
            ->and($warnings->firstWhere('code', 'block_unknown'))->toMatchArray(['part_id' => null, 'action' => 'pick_part'])
            ->and($warnings->where('code', 'block_kept')->map(static fn (array $warning) => [$warning['part_id'], $warning['text_he']])->values()->all())->toBe([
                ['b33', 'החלק הזה מסיים מקטע בקובץ ה-Word, ולכן אי אפשר להעביר אותו או להסיר אותו. הוא נשאר במקומו.'],
                ['b4', 'לקובץ ה-Word אין כותרת עליונה להעביר אליה את החלק הזה, ולכן הוא נשאר במקומו.'],
            ])
            ->and($warnings->pluck('code'))->not->toContain('engine');
    });
});

describe('a full form, on the server', function () {
    beforeEach(function () {
        Cache::put('studio:docs-engine-version', '0.5.3.6', now()->addMinutes(5));
        $this->analysis = clerkSheetRead();
    });

    it('offers no place for the new form, whatever the engine suggests', function () {
        expect(clerkSheetRead()['suggested_region'])->not->toBeNull()
            ->and(($this->show)(($this->upload)())['suggested_region'])->toBeNull();
    });

    it('draws or generates in it only once the person marked where the new form goes, and says so in Hebrew', function () {
        $id = ($this->upload)();
        $refused = ['message' => trans('studio.template.region_needed'), 'code' => 'region_needed', 'action' => 'mark_region'];
        expect(trans('studio.template.region_needed', [], 'he'))->toBe('התבנית הזו היא טופס שלם. לפני שיוצרים בה טופס, סמנו על העמוד איפה ייכנס הטופס החדש, או בחרו את כל הגוף שבין הכותרות.');

        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertStatus(422)->assertExactJson($refused);
        $this->postJson(route('studio.generate', $this->workspace), ['template_id' => $id, 'messages' => [['role' => 'user', 'content' => 'טופס בקשה לקצבה']]])
            ->assertStatus(422)->assertExactJson($refused);
        expect($this->generated)->toBe([]);

        // The body between the header and the footer, as the client sends it: drawn there.
        $body = clerkSheetRead()['body_area'];
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => $body])->assertOk();
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
        expect($this->generated)->toHaveCount(1);

        // Back to nothing marked: refused again, never a place of the engine's.
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => null])->assertOk();
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertStatus(422)->assertJsonPath('code', 'region_needed');
    });

    it('starts the form where the frame does: at the first place at or after its top, never above a line the frame shows above it', function () {
        $id = ($this->upload)();
        $at = function (array $box, int $page) use ($id): ?string {
            $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['page' => $page, 'box' => $box]])->assertOk();

            return \App\Service\Studio\StudioTemplateRenderer::insertAt(StudioTemplate::findOrFail($id));
        };

        // Page 2's empty body, the frame after «שליחת מייל להורה/ הורים» (b33): after it, at the end - as sent.
        expect($at(['x' => 0.15, 'y' => 0.2, 'w' => 0.7, 'h' => 0.6], 2))->toBe('end');
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
        expect(end($this->generated)['insert_at'])->toBe('end')
            // The frame from b33's top: before it.
            ->and($at(['x' => 0.15, 'y' => 0.1298, 'w' => 0.7, 'h' => 0.6], 2))->toBe('b33:before')
            // On page 1, between b7's top and b8's: from b8, the first place after the frame's top,
            // though b7's is nearer.
            ->and($at(['x' => 0.15, 'y' => 0.252, 'w' => 0.7, 'h' => 0.3], 1))->toBe('b8:before')
            // Under every place of page 1: page 2's first.
            ->and($at(['x' => 0.15, 'y' => 0.5, 'w' => 0.7, 'h' => 0.2], 1))->toBe('b33:before');
    });

    it('names only the header and the footer the Word file has, when it says what a full form keeps', function () {
        $without = static fn (string ...$frame) => ['parts' => array_values(array_filter(clerkSheetRead()['parts'], static fn (array $part) => ! in_array($part['kind'], $frame, true)))] + clerkSheetRead();
        $said = function (array $analysis): string {
            $this->analysis = $analysis;

            return collect(($this->show)(($this->upload)())['warnings'])->firstWhere('code', 'full_form')['text_he'];
        };

        expect($said(clerkSheetRead()))->toBe('זה טופס שלם ולא נייר מכתבים. הכותרות העליונה והתחתונה שלו יישמרו. סמנו על העמוד איפה ייכנס הטופס החדש.')
            ->and($said($without('footer')))->toBe('זה טופס שלם ולא נייר מכתבים. הכותרת העליונה שלו תישמר. סמנו על העמוד איפה ייכנס הטופס החדש.')
            ->and($said($without('header')))->toBe('זה טופס שלם ולא נייר מכתבים. הכותרת התחתונה שלו תישמר. סמנו על העמוד איפה ייכנס הטופס החדש.')
            ->and($said($without('header', 'footer')))->toBe('זה טופס שלם ולא נייר מכתבים. סמנו על העמוד איפה ייכנס הטופס החדש.');

        // Its refusal offers the whole body as the editor names it for those the file has.
        $refused = function (array $analysis): string {
            $this->analysis = $analysis;
            $id = ($this->upload)();

            return $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertStatus(422)->assertJsonPath('code', 'region_needed')->json('message');
        };
        app()->setLocale('he');
        expect($refused(clerkSheetRead()))->toEndWith('או בחרו את כל הגוף שבין הכותרות.')
            ->and($refused($without('footer')))->toBe('התבנית הזו היא טופס שלם. לפני שיוצרים בה טופס, סמנו על העמוד איפה ייכנס הטופס החדש, או בחרו את כל הגוף שמתחת לכותרת העליונה.')
            ->and($refused($without('header')))->toEndWith('או בחרו את כל הגוף שמעל הכותרת התחתונה.')
            ->and($refused($without('header', 'footer')))->toEndWith('או בחרו את כל העמוד.');

        // A logo with its organisation's details at the top of the body (0.5.3.9): the body under it, as the editor names it, footer or not.
        $letterhead = static function (array $analysis): array {
            $analysis['parts'] = array_map(static fn (array $part) => $part['id'] === 'b4' ? $part + ['letterhead' => true] : $part, $analysis['parts']);

            return $analysis;
        };
        expect($refused($letterhead(clerkSheetRead())))->toBe('התבנית הזו היא טופס שלם. לפני שיוצרים בה טופס, סמנו על העמוד איפה ייכנס הטופס החדש, או בחרו את כל הגוף שמתחת ללוגו ופרטי הארגון.')
            ->and($refused($letterhead($without('header'))))->toEndWith('או בחרו את כל הגוף שמתחת ללוגו ופרטי הארגון.')
            ->and($refused($letterhead($without('footer'))))->toBe('התבנית הזו היא טופס שלם. לפני שיוצרים בה טופס, סמנו על העמוד איפה ייכנס הטופס החדש, או בחרו את כל הגוף שמתחת ללוגו ופרטי הארגון.')
            ->and($refused($letterhead($without('header', 'footer'))))->toEndWith('או בחרו את כל הגוף שמתחת ללוגו ופרטי הארגון.');
    });

    it('leaves a letterhead as it was: its own suggestion, and drawn with nothing marked', function () {
        $this->analysis = letterhead(['engine_version' => '0.5.3.6', 'document_kind' => 'letterhead', 'suggested_insert_at' => 'b2:before',
            'suggested_region' => ['page' => 1, 'box' => ['x' => 0.1, 'y' => 0.175, 'w' => 0.8, 'h' => 0.62]]]);
        $id = ($this->upload)();

        expect(($this->show)($id)['suggested_region'])->toBe(['page' => 1, 'box' => ['x' => 0.1, 'y' => 0.175, 'w' => 0.8, 'h' => 0.62]]);
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
    });
});

describe('a line that is the frame\'s', function () {
    beforeEach(function () {
        Cache::put('studio:docs-engine-version', '0.5.3.6', now()->addMinutes(5));
        config(['studio.templates.frame_moves_from' => '0.5.3.6']);
        $line = fn (string $id, int $page, float $y, string $text, string $kind = 'fixed_text') => ['id' => $id, 'kind' => $kind, 'page' => $page, 'excerpt' => $text,
            'box' => ['x' => 0.1, 'y' => $y, 'w' => 0.8, 'h' => 0.02]];
        $sheet = letterhead(['engine_version' => '0.5.3.6', 'document_kind' => 'letterhead', 'page_count' => 2, 'suggested_region' => null]);
        $sheet['pages'][] = ['page' => 2, 'width' => 909, 'height' => 1286, 'png_b64' => base64_encode(StudioFakes::png())];
        $sheet['parts'] = [
            ['id' => 'hdr', 'kind' => 'header', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.03, 'w' => 0.8, 'h' => 0.1]],
            ['id' => 'hdr', 'kind' => 'header', 'page' => 2, 'box' => ['x' => 0.1, 'y' => 0.03, 'w' => 0.8, 'h' => 0.1]],
            // The organisation's lines typed into the body of each page, at the same height.
            $line('b1', 1, 0.14, 'מינהל הביטוח והגבייה – אגף "גביה" ממעסיקים ומעצמאים, סניף ירושלים'),
            $line('b2', 1, 0.17, 'בקשה להחזר דמי ביטוח', 'title'),
            $line('b3', 1, 0.25, 'תעודת לידה'),
            $line('b20', 1, 0.9, 'טל׳ 02-6709211 פקס 02-6709220'),
            $line('b21', 2, 0.14, 'מינהל הביטוח והגבייה – אגף "גביה" ממעסיקים ומעצמאים, סניף ירושלים'),
            $line('b22', 2, 0.17, 'בקשה להחזר דמי ביטוח', 'title'),
            $line('b23', 2, 0.2, 'שליחת מייל להורה/ הורים'),
            $line('b30', 2, 0.9, 'טל׳ 02-6709211 פקס 02-6709220'),
        ];
        $this->analysis = $sheet;
    });

    it('says a line the template repeats at the same height on each page is the frame\'s, naming it, on its first page', function () {
        $warnings = collect(($this->show)(($this->upload)())['warnings'])->whereIn('code', ['header_outside', 'footer_inside_body'])->values()->all();

        expect($warnings)->toBe([
            [
                'code' => 'header_outside',
                // Up to its first 40 characters, cut between words, its own quotes as written.
                'text_he' => 'נראה שהשורה «מינהל הביטוח והגבייה – אגף "גביה"…» שייכת לכותרת העליונה. אם כן, סמנו אותה ככותרת עליונה.',
                'part_id' => 'b1',
                'action' => 'pick_part',
                'level' => 'warning',
            ],
            [
                'code' => 'footer_inside_body',
                'text_he' => 'נראה שהשורה «טל׳ 02-6709211 פקס 02-6709220» שייכת לכותרת התחתונה. אם כן, סמנו אותה ככותרת תחתונה.',
                'part_id' => 'b20',
                'action' => 'pick_part',
                'level' => 'warning',
            ],
        ]);
    });

    it('says nothing of the frame, and offers no header or footer, until the engine moves a line there over nothing of its own', function () {
        // 0.5.3.7 draws a line made the header over a letterhead's floating header (the clerk sheet's b33).
        config(['studio.templates.frame_moves_from' => null]);
        $id = ($this->upload)();
        $template = ($this->show)($id);

        expect(collect($template['warnings'])->pluck('code')->intersect(['header_outside', 'footer_inside_body'])->all())->toBe([])
            ->and(collect($template['parts'])->firstWhere('id', 'b23')['roles'])->toBe(['declaration', 'signatures', 'fixed_text', 'ignore']);

        // Not taken; one marked so before the engine stopped doing it is kept, said not to apply, and never sent.
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['parts' => [['id' => 'b23', 'kind' => 'header']]])->assertStatus(422);
        config(['studio.templates.frame_moves_from' => '0.5.3.6']);
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['parts' => [['id' => 'b23', 'kind' => 'header'], ['id' => 'b3', 'kind' => 'ignore']]])->assertOk();
        config(['studio.templates.frame_moves_from' => null]);
        $marked = ($this->show)($id);
        expect(collect($marked['parts'])->firstWhere('id', 'b23')['applied'])->toBeFalse()
            ->and(collect($marked['warnings'])->firstWhere('code', 'part_not_applied'))->toMatchArray(['part_id' => 'b23', 'action' => 'pick_part']);
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
        expect(end($this->generated))->toMatchArray(['remove_blocks' => ['b3']])
            ->and(end($this->generated))->not->toHaveKey('header_blocks');
    });

    it('never says it of a row the form repeats mid-page, one for each of two people', function () {
        $row = fn (string $id, int $page) => ['id' => $id, 'kind' => 'fixed_text', 'page' => $page, 'excerpt' => 'שם משפחה שם פרטי מספר זהות',
            'box' => ['x' => 0.1, 'y' => 0.45, 'w' => 0.8, 'h' => 0.02]];
        $this->analysis['parts'] = [...$this->analysis['parts'], $row('b10', 1), $row('b26', 2)];

        $warnings = collect(($this->show)(($this->upload)())['warnings'])->whereIn('code', ['header_outside', 'footer_inside_body']);

        expect($warnings->pluck('part_id')->all())->toBe(['b1', 'b20'])
            ->and($warnings->pluck('part_id'))->not->toContain('b10', 'b26');
    });

    it('never says it of a title, of a line on one page only, of a later page\'s first line, or of a line already marked', function () {
        // A running head that starts on page 2 is that page's first line: left alone.
        $this->analysis['parts'] = array_values(array_filter($this->analysis['parts'], static fn (array $part) => ! in_array($part['id'], ['b1', 'b20'], true)));
        $id = ($this->upload)();
        expect(collect(($this->show)($id)['warnings'])->pluck('code')->intersect(['header_outside', 'footer_inside_body'])->all())->toBe([]);

        // Repeated on both pages, then marked the header by the person: said no more.
        $this->analysis = array_replace($this->analysis, ['parts' => [...$this->analysis['parts'],
            ['id' => 'b1', 'kind' => 'fixed_text', 'page' => 1, 'excerpt' => 'מינהל הביטוח והגבייה – אגף "גביה" ממעסיקים ומעצמאים, סניף ירושלים', 'box' => ['x' => 0.1, 'y' => 0.14, 'w' => 0.8, 'h' => 0.02]]]]);
        $id = ($this->upload)();
        expect(collect(($this->show)($id)['warnings'])->firstWhere('code', 'header_outside')['part_id'] ?? null)->toBe('b1');
        $marked = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['parts' => [['id' => 'b1', 'kind' => 'header']]])->assertOk()->json('template');
        expect(collect($marked['warnings'])->firstWhere('code', 'header_outside'))->toBeNull();
    });
});

/** A letterhead with a declaration and a signature block of its own, as the engine read them. */
function letterheadOwnBlocks(): array
{
    $sheet = letterhead(['suggested_insert_at' => 'b2:before', 'has_declaration' => true]);
    $sheet['parts'][] = ['id' => 'b3', 'kind' => 'declaration', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.6, 'w' => 0.8, 'h' => 0.06]];

    return $sheet;
}

/*
 * C1-24 (R4 #6): the engine reads which blocks are a template's own
 * declaration and signature block before anything it is told, so a person
 * marking its own signature block as fixed text, or its declaration as the
 * signature block, changed nothing while the API said it applied. The
 * engine applies the roles a person gave the parts once it reads them
 * (`roles`, from roles_from); before it, such a mark is said not to apply.
 */
describe('the roles a person gave a Word template\'s parts', function () {
    beforeEach(function () {
        $this->analysis = letterheadOwnBlocks();
        $this->mark = fn (string $id, array $parts) => $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['parts' => $parts])->assertOk()->json('template');
        $this->sample = function (string $id): array {
            $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();

            return end($this->generated);
        };
    });

    it('sends the engine each role a person gave, once it applies them, and draws the form as they say', function () {
        Cache::put('studio:docs-engine-version', '0.5.3.11', now()->addMinutes(5));
        $id = ($this->upload)();

        // Its own signature block made text, its declaration text, a line of the body the declaration.
        $marked = ($this->mark)($id, [['id' => 'b2', 'kind' => 'fixed_text'], ['id' => 'b3', 'kind' => 'fixed_text'], ['id' => 'b1', 'kind' => 'declaration']]);
        $request = ($this->sample)($id);

        expect(collect($marked['parts'])->where('applied', false)->all())->toBe([])
            ->and(collect($marked['warnings'])->pluck('code'))->not->toContain('part_not_applied')
            ->and($request['roles'])->toBe(['b1' => 'declaration', 'b2' => 'fixed_text', 'b3' => 'fixed_text'])
            // The form brings its own signatures (the template has none now), not its declaration (b1 is it).
            ->and($request['spec']['signatures'])->toBe([['role' => 'חתימת הפונה']])
            ->and($request['spec']['declaration'])->toBeNull();

        // Taken back: no role left to send.
        ($this->mark)($id, [['id' => 'b2', 'kind' => 'signatures'], ['id' => 'b3', 'kind' => 'declaration'], ['id' => 'b1', 'kind' => 'fixed_text']]);
        expect(($this->sample)($id))->not->toHaveKey('roles');
    });

    it('sends them, as shipped, to engine 0.5.3.11, the first that applies them, and not to 0.5.3.10 before it', function () {
        expect(config('studio.templates.roles_from'))->toBe('0.5.3.11');
        $id = ($this->upload)();
        ($this->mark)($id, [['id' => 'b2', 'kind' => 'fixed_text'], ['id' => 'b1', 'kind' => 'declaration']]);

        // The engine before it: its own signature block made text is said not to apply, and no role is sent.
        Cache::put('studio:docs-engine-version', '0.5.3.10', now()->addMinutes(5));
        expect(collect(($this->show)($id)['parts'])->firstWhere('id', 'b2'))->toMatchArray(['kind' => 'fixed_text', 'engine_kind' => 'signatures', 'applied' => false])
            ->and(($this->sample)($id))->not->toHaveKey('roles');

        // The engine that applies them, as its health check names its build.
        Cache::put('studio:docs-engine-version', '0.5.3.11+28439a188', now()->addMinutes(5));
        expect(collect(($this->show)($id)['parts'])->firstWhere('id', 'b2'))->toMatchArray(['kind' => 'fixed_text', 'engine_kind' => 'signatures', 'applied' => true])
            ->and(($this->sample)($id)['roles'])->toBe(['b1' => 'declaration', 'b2' => 'fixed_text']);
    });

    it('says a role the engine does not apply yet does nothing, and never sends one to it', function () {
        $id = ($this->upload)();

        $marked = ($this->mark)($id, [['id' => 'b2', 'kind' => 'fixed_text'], ['id' => 'b1', 'kind' => 'declaration']]);
        expect(collect($marked['parts'])->firstWhere('id', 'b2'))->toMatchArray(['kind' => 'fixed_text', 'engine_kind' => 'signatures', 'applied' => false])
            // A line of the body the API makes the declaration itself.
            ->and(collect($marked['parts'])->firstWhere('id', 'b1'))->toMatchArray(['kind' => 'declaration', 'applied' => true])
            ->and(collect($marked['warnings'])->firstWhere('code', 'part_not_applied'))->toMatchArray(['part_id' => 'b2', 'action' => 'pick_part'])
            ->and(($this->sample)($id))->not->toHaveKey('roles');
    });

    it('says in Hebrew that the template brings its own declaration, and which part to mark if it is not one', function () {
        $this->drawnWarnings = ["declaration_in_template: the template's own declaration is kept, the spec's is not drawn"];
        $id = ($this->upload)();

        $sample = $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk()->json('warnings');
        expect(collect($sample)->firstWhere('code', 'declaration_in_template'))->toBe([
            'code' => 'declaration_in_template',
            'text_he' => 'בתבנית יש הצהרה משלה, ולכן הטופס לא יוסיף הצהרה. אם זו לא הצהרה, סמנו אותה כטקסט קבוע.',
            'part_id' => 'b3',
            'action' => 'pick_part',
            'level' => 'warning',
        ])->and(collect($sample)->pluck('code'))->not->toContain('engine');
    });
});
