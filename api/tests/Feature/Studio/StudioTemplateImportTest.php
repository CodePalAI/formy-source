<?php

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioTemplate;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;

/**
 * R3: a quick template's header and footer taken from a file the
 * organisation already has (a PDF, a Word file, a picture, a form in its
 * library): read a page, confirm the bands, cut them out, and print them in
 * place of the built header and footer, from the engine that prints them.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    $this->bands = [];
    $this->crops = [];
    $this->generated = [];
    $this->bandsAnswer = null;

    StudioFakes::engine([
        'healthz' => ['status' => 'ok', 'engine_version' => '0.5.3.4+abc123'],
        'bands/analyze' => function (Request $request) {
            $this->bands[] = $request->data();
            if ($this->bandsAnswer !== null) {
                return ($this->bandsAnswer)($request);
            }

            return [
                'engine_version' => '0.5.3.4', 'format' => 'pdf', 'kind' => 'page', 'page_count' => 3, 'page' => $request['page'],
                'page_size_pt' => ['width' => 595.3, 'height' => 841.9],
                'image' => ['png_b64' => base64_encode(StudioFakes::png()), 'width' => 1075, 'height' => 1520, 'dpi' => 130],
                'header' => ['y0' => 0, 'y1' => 0.1412, 'confidence' => 0.861],
                'footer' => ['y0' => 0.91, 'y1' => 1.0, 'confidence' => 0.72],
                // What a crop would take out, wherever the bands end up.
                'candidates' => [
                    ['kind' => 'page_number', 'text' => 'עמוד 1 מתוך 3', 'box' => ['x' => 0.1, 'y' => 0.05, 'w' => 0.2, 'h' => 0.02]],
                    ['kind' => 'form_code', 'text' => 'בל/972 (04.2026)', 'box' => ['x' => 0.8, 'y' => 0.98, 'w' => 0.1, 'h' => 0.01]],
                    ['kind' => 'odd', 'text' => 'no box'],
                ],
                'warnings' => [],
            ];
        },
        'bands/crop' => function (Request $request) {
            $this->crops[] = $request->data();
            // As the engine answers: what it took out, each naming its band, boxes as fractions of the page.
            $removed = ($request['remove'] ?? true) && $request['header'] ? [
                ['band' => 'header', 'kind' => 'page_number', 'text' => 'עמוד 1 מתוך 2', 'box' => ['x' => 0.1, 'y' => 0.08, 'w' => 0.2, 'h' => 0.02]],
                // A title it was told, found printed in the band.
                ...(isset($request['title']) ? [['band' => 'header', 'kind' => 'title', 'text' => $request['title'], 'box' => ['x' => 0.3, 'y' => 0.12, 'w' => 0.4, 'h' => 0.02]]] : []),
            ] : [];
            $cut = fn (?array $band) => $band === null ? null : ['png_b64' => base64_encode(StudioFakes::png()), 'width' => 2480, 'height' => 350];

            // A footer that was only its code is blank once the code is out.
            $warnings = ($request['remove'] ?? true) && $request['footer'] ? ['band_blank: footer'] : [];

            return ['engine_version' => '0.5.3.4', 'header' => $cut($request['header']), 'footer' => $cut($request['footer']), 'removed' => $removed, 'warnings' => $warnings];
        },
        'generate' => function (Request $request) {
            $this->generated[] = $request->data();

            return [
                'engine_version' => '0.5.3.4', 'docx_b64' => base64_encode(DocumentFixtures::docx('טופס לדוגמה')), 'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)),
                'page_count' => 1, 'previews' => [['page' => 1, 'width' => 662, 'height' => 935, 'png_b64' => base64_encode(StudioFakes::png())]],
            ];
        },
    ]);
    Cache::forget('studio:docs-engine-version');

    [$this->user, $this->workspace] = StudioFakes::actingMember();
    $this->analyze = fn (array $data, array $files = []) => $this->post(route('studio.templates.import.analyze', $this->workspace), $data + $files, ['Accept' => 'application/json']);
});

it('reads a page of a PDF, keeps the file privately, and answers another look at the same page from what it kept', function () {
    $first = ($this->analyze)(['page' => 1], ['file' => UploadedFile::fake()->createWithContent('כותרת העירייה.pdf', DocumentFixtures::pdf(3))])->assertOk();
    $sourceId = $first->json('source_id');

    expect($first->json())->toMatchArray([
        'name' => 'כותרת העירייה.pdf', 'kind' => 'pdf', 'format' => 'pdf', 'page' => 1, 'page_count' => 3, 'width' => 1075, 'height' => 1520,
        'page_size_pt' => ['width' => 595.3, 'height' => 841.9],
        'header' => ['y0' => 0, 'y1' => 0.1412, 'confidence' => 0.86],
        'footer' => ['y0' => 0.91, 'y1' => 1, 'confidence' => 0.72],
        'images_available' => true, 'banner' => false,
        'removal_candidates' => [
            ['kind' => 'page_number', 'text' => 'עמוד 1 מתוך 3', 'page_box' => ['x' => 0.1, 'y' => 0.05, 'w' => 0.2, 'h' => 0.02]],
            ['kind' => 'form_code', 'text' => 'בל/972 (04.2026)', 'page_box' => ['x' => 0.8, 'y' => 0.98, 'w' => 0.1, 'h' => 0.01]],
        ],
    ])
        ->and($first->json('page_url'))->toContain('/studio-files')
        ->and(Storage::exists("studio/{$this->workspace->id}/templates/imports/{$sourceId}/source.pdf"))->toBeTrue()
        ->and($this->bands[0])->toMatchArray(['filename' => 'source.pdf', 'page' => 1, 'input_b64' => base64_encode(DocumentFixtures::pdf(3))])
        // An uploaded file: no number or title of its own is known.
        ->and($this->bands[0])->not->toHaveKeys(['form_code', 'title']);

    // Page 1 again: from what was kept. Page 2: by the source, no second upload.
    ($this->analyze)(['source_id' => $sourceId, 'page' => 1])->assertOk()->assertJsonPath('source_id', $sourceId);
    ($this->analyze)(['source_id' => $sourceId, 'page' => 2])->assertOk()->assertJsonPath('page', 2)->assertJsonPath('name', 'כותרת העירייה.pdf');
    expect($this->bands)->toHaveCount(2)
        ->and($this->bands[1]['page'])->toBe(2);

    ($this->analyze)(['source_id' => $sourceId, 'page' => 4])->assertStatus(422)->assertJsonPath('errors.page.0', trans('studio.template.import.page_not_found'));
});

it('reads a picture as one page that is all header, and a Word file as Word', function () {
    $this->bandsAnswer = fn (Request $request) => [
        'engine_version' => '0.5.3.4', 'format' => 'png', 'kind' => 'image', 'page_count' => 1, 'page' => 1,
        'page_size_pt' => ['width' => 595.3, 'height' => 120.0],
        'image' => ['png_b64' => base64_encode(StudioFakes::png()), 'width' => 1075, 'height' => 217],
        'header' => ['y0' => 0, 'y1' => 1, 'confidence' => 1], 'footer' => null,
    ];
    ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent('לוגו.png', StudioFakes::png())])
        ->assertOk()->assertJsonPath('kind', 'image')->assertJsonPath('banner', true)->assertJsonPath('footer', null)->assertJsonPath('header.y1', 1);

    // A page saved as a picture: bands of its own, like a scan.
    $this->bandsAnswer = null;
    ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent('עמוד1.png', StudioFakes::png())])
        ->assertOk()->assertJsonPath('kind', 'image')->assertJsonPath('banner', false)->assertJsonPath('footer.y0', 0.91);
    expect(end($this->bands)['filename'])->toBe('source.png');

    $this->bandsAnswer = null;
    ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent('מכתב.docx', DocumentFixtures::docx('מכתב'))])->assertOk()->assertJsonPath('kind', 'word');
    expect(end($this->bands)['filename'])->toBe('source.docx');
});

it('reads a form in the library as it is now, and never another workspace\'s', function () {
    $id = $this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('t8003.pdf', DocumentFixtures::pdf(2))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    StudioDocument::whereKey($id)->update(['form_code' => '8003', 'title' => 'בקשה לקצבה']);
    $version = StudioDocument::findOrFail($id)->currentVersion;

    $sourceId = ($this->analyze)(['document_id' => $id, 'page' => 1])->assertOk()->assertJsonPath('name', 'טופס 8003 – בקשה לקצבה')->json('source_id');
    expect(end($this->bands)['input_b64'])->toBe(base64_encode(Storage::get($version->storage_path)))
        // Its number and title go to the engine, so what a crop would take out is found exactly.
        ->and(end($this->bands))->toMatchArray(['form_code' => '8003', 'title' => 'בקשה לקצבה']);

    // Its form number and title are known: the engine is told them, to take out exactly those.
    $cut = $this->postJson(route('studio.templates.import.crop', $this->workspace), ['source_id' => $sourceId, 'page' => 1, 'header' => ['y0' => 0, 'y1' => 0.2], 'footer' => ['y0' => 0.9, 'y1' => 1]])->assertCreated();
    expect(end($this->crops))->toMatchArray(['form_code' => '8003', 'title' => 'בקשה לקצבה', 'remove' => true])
        ->and(collect($cut->json('header.removed'))->pluck('kind')->all())->toBe(['page_number', 'title'])
        ->and(collect($cut->json('header.removed'))->firstWhere('kind', 'title')['text'])->toBe('בקשה לקצבה');

    $other = $this->createUserWorkspace($this->user);
    StudioFakes::grant($other);
    $this->post(route('studio.templates.import.analyze', $other), ['document_id' => $id], ['Accept' => 'application/json'])
        ->assertNotFound()->assertJsonPath('message', trans('studio.document.not_found'));
    ($this->analyze)(['document_id' => 'not-a-uuid'])->assertNotFound();
});

it('says in Hebrew why a file cannot be read, and what to do', function () {
    ($this->analyze)([], ['file' => UploadedFile::fake()->create('גדול.pdf', 16 * 1024, 'application/pdf')])
        ->assertStatus(422)->assertJsonPath('errors.file.0', trans('studio.template.import.too_large'));
    ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent('רשימה.txt', 'שורה אחת')])
        ->assertStatus(422)->assertJsonPath('errors.file.0', trans('studio.template.import.unsupported'));
    ($this->analyze)([])->assertStatus(422)->assertJsonPath('errors.file.0', trans('studio.template.import.no_file'));
    ($this->analyze)(['source_id' => (string) Str::uuid()])->assertNotFound()->assertJsonPath('message', trans('studio.template.import.source_not_found'));

    foreach (['encrypted' => 'encrypted', 'corrupt_input' => 'unreadable', 'unsupported_format' => 'unreadable'] as $code => $key) {
        $this->bandsAnswer = fn () => Http::response(['error' => ['code' => $code, 'message' => 'no']], 422);
        ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent('x.pdf', DocumentFixtures::pdf(1))])
            ->assertStatus(422)->assertJsonPath('message', trans('studio.template.import.' . $key));
    }

    // In the words the spec gives, as people see them.
    expect(collect(['too_large', 'unsupported', 'encrypted', 'unreadable'])->map(fn (string $key) => trans('studio.template.import.' . $key, [], 'he'))->all())
        ->toBe(['הקובץ גדול מ-15MB', 'אפשר להעלות PDF, Word או תמונה (PNG או JPG)', 'הקובץ מוגן בסיסמה', 'לא הצלחנו לקרוא את הקובץ. נסו קובץ אחר.']);
    $this->bandsAnswer = fn () => Http::response(['error' => ['code' => 'busy']], 503);
    config(['services.docs_engine.retries' => 0]);
    ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent('x.pdf', DocumentFixtures::pdf(1))])
        ->assertStatus(503)->assertJsonPath('message', trans('studio.template.import.busy'));
});

it('is not offered on an engine that cannot read a file\'s header yet, and asks it nothing', function () {
    StudioFakes::engine(['healthz' => ['status' => 'ok', 'engine_version' => '0.5.3.3']]);
    Cache::forget('studio:docs-engine-version');

    ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent('x.pdf', DocumentFixtures::pdf(1))])
        ->assertStatus(503)->assertJsonPath('message', trans('studio.template.import.soon'));
    expect($this->bands)->toBe([]);
});

it('cuts out the bands a person confirmed as the template\'s pictures', function () {
    $sourceId = ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent('כותרת.pdf', DocumentFixtures::pdf(3))])->json('source_id');
    Log::spy();

    $cut = $this->postJson(route('studio.templates.import.crop', $this->workspace), [
        'source_id' => $sourceId, 'page' => 1, 'header' => ['y0' => 0, 'y1' => 0.16], 'footer' => ['y0' => 0.9, 'y1' => 1],
    ])->assertCreated();

    $header = $cut->json('header');
    expect($header)->toMatchArray(['width' => 2480, 'height' => 350])
        ->and($header['url'])->toContain('/studio-files')
        ->and($cut->json('footer.asset_id'))->toBeString()
        ->and($cut->json('name'))->toBe('כותרת.pdf')
        ->and(Storage::exists("studio/{$this->workspace->id}/templates/assets/{$header['asset_id']}.png"))->toBeTrue()
        ->and($this->crops[0])->toMatchArray(['page' => 1, 'header' => ['y0' => 0, 'y1' => 0.16], 'footer' => ['y0' => 0.9, 'y1' => 1], 'remove' => true])
        // A file of its own: no form number or title is known, the engine finds what to take out.
        ->and($this->crops[0])->not->toHaveKeys(['form_code', 'title'])
        ->and($cut->json('keep_numbers'))->toBeFalse()
        // Under its band; where it was, on the band's picture (0.16 of the page high) and on the page.
        ->and($cut->json('header.removed'))->toBe([[
            'kind' => 'page_number', 'text' => 'עמוד 1 מתוך 2',
            'box' => ['x' => 0.1, 'y' => 0.5, 'w' => 0.2, 'h' => 0.125],
            'page_box' => ['x' => 0.1, 'y' => 0.08, 'w' => 0.2, 'h' => 0.02],
        ]])
        ->and($cut->json('footer.removed'))->toBe([])
        ->and($cut->json('header.blank'))->toBeFalse()
        ->and($cut->json('footer.blank'))->toBeTrue()
        ->and($cut->json('warnings'))->toBe(['band_blank: footer']);

    // Cut again untouched: «השארה כמו שהם».
    $untouched = $this->postJson(route('studio.templates.import.crop', $this->workspace), [
        'source_id' => $sourceId, 'page' => 1, 'header' => ['y0' => 0, 'y1' => 0.16], 'keep_numbers' => true,
    ])->assertCreated();
    expect(end($this->crops)['remove'])->toBeFalse()
        ->and($untouched->json('keep_numbers'))->toBeTrue()
        ->and($untouched->json('header.removed'))->toBe([]);
    $this->postJson(route('studio.templates.import.crop', $this->workspace), ['source_id' => $sourceId, 'page' => 1, 'header' => ['y0' => 0, 'y1' => 0.16], 'remove' => false])->assertCreated();
    expect(end($this->crops)['remove'])->toBeFalse();

    // One log line says what was asked and what came back, never the file.
    Log::shouldHaveReceived('info')->withArgs(fn (string $message, array $context = []) => $message === 'Studio template import crop'
        && $context['source'] === 'file' && $context['format'] === 'pdf' && $context['sha256'] === hash('sha256', DocumentFixtures::pdf(3))
        && $context['header'] === ['y0' => 0.0, 'y1' => 0.16] && $context['remove'] === true && $context['removed'] === ['header:page_number']
        && ! array_key_exists('input_b64', $context));

    // Only the footer.
    $this->postJson(route('studio.templates.import.crop', $this->workspace), ['source_id' => $sourceId, 'page' => 2, 'footer' => ['y0' => 0.9, 'y1' => 1]])
        ->assertCreated()->assertJsonPath('header', null);

    $crop = fn (array $data) => $this->postJson(route('studio.templates.import.crop', $this->workspace), ['source_id' => $sourceId, 'page' => 1] + $data);
    $crop([])->assertStatus(422)->assertJsonPath('errors.header.0', trans('studio.template.import.no_band'));
    $crop(['header' => ['y0' => 0.5, 'y1' => 0.2]])->assertStatus(422)->assertJsonPath('errors.header.0', trans('studio.template.import.band_invalid'));
    // Thinner than 2% of the page, judged on the values sent as the engine judges them.
    $crop(['footer' => ['y0' => 0.99, 'y1' => 1]])->assertStatus(422)->assertJsonPath('errors.footer.0', trans('studio.template.import.band_invalid'));
    $crop(['header' => ['y0' => 0.10, 'y1' => 0.12]])->assertStatus(422)->assertJsonPath('errors.header.0', trans('studio.template.import.band_invalid'));
    $crop(['header' => ['y0' => 0.09996, 'y1' => 0.12]])->assertStatus(422)->assertJsonPath('errors.header.0', trans('studio.template.import.band_invalid'));
    expect(\App\Service\Studio\StudioTemplateImports::band(['y0' => 0.1, 'y1' => 0.1201]))->toBe(['y0' => 0.1, 'y1' => 0.1201]);
    $crop(['header' => ['y0' => 0, 'y1' => 1.4]])->assertStatus(422)->assertJsonValidationErrors(['header.y1' => trans('studio.template.import.band_invalid')]);
});

it('prints a header and footer taken from a file in place of the built ones, from the engine that prints them, and keeps the built fields', function () {
    $sourceId = ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent('כותרת.pdf', DocumentFixtures::pdf(1))])->json('source_id');
    $cut = $this->postJson(route('studio.templates.import.crop', $this->workspace), ['source_id' => $sourceId, 'page' => 1, 'header' => ['y0' => 0, 'y1' => 0.16], 'footer' => ['y0' => 0.9, 'y1' => 1]])->json();
    $fields = [
        'name_he' => 'מכתבי העירייה', 'org_name_he' => 'עיריית הדוגמה', 'lines' => ['אגף הרווחה'], 'footer_he' => 'רחוב הדוגמה 1',
        'header_image_asset_id' => $cut['header']['asset_id'], 'header_image_name' => 'כותרת.pdf',
        'footer_image_asset_id' => $cut['footer']['asset_id'], 'footer_image_name' => 'כותרת.pdf',
    ];

    $template = $this->postJson(route('studio.templates.quick', $this->workspace), $fields)->assertCreated()->json('template');
    expect($template['quick'])->toMatchArray([
        'header_image_asset_id' => $cut['header']['asset_id'], 'header_image_name' => 'כותרת.pdf',
        'footer_image_asset_id' => $cut['footer']['asset_id'], 'footer_image_name' => 'כותרת.pdf',
        'org_name_he' => 'עיריית הדוגמה', 'lines' => ['אגף הרווחה'], 'footer_he' => 'רחוב הדוגמה 1', 'images_available' => true,
    ])
        ->and($template['quick']['header_image_url'])->toContain('/studio-files')
        ->and($template['settings'])->not->toHaveKeys(['header_image_path', 'footer_image_path']);

    // The engine that prints them gets both pictures, with words for a screen reader.
    $sent = end($this->generated);
    expect($sent['spec']['template'])->toMatchArray(['header_image' => 'studio_asset:header_image', 'footer_image' => 'studio_asset:footer_image'])
        ->and($sent['spec']['template'])->not->toHaveKeys(['header_image_path', 'header_image_name'])
        ->and(((array) $sent['assets'])['studio_asset:header_image'])->toMatchArray(['b64' => base64_encode(StudioFakes::png()), 'alt_he' => 'כותרת עיריית הדוגמה'])
        ->and(((array) $sent['assets'])['studio_asset:footer_image']['alt_he'])->toBe('כותרת תחתונה של הטופס');

    // Back to the built header: the picture goes, the built fields were there all along.
    $changed = $this->patchJson(route('studio.templates.update', [$this->workspace, $template['id']]), ['header_image_asset_id' => null, 'header_image_name' => ''])->assertOk()->json('template.quick');
    expect($changed)->toMatchArray(['header_image_asset_id' => null, 'header_image_url' => null, 'header_image_name' => '', 'org_name_he' => 'עיריית הדוגמה', 'footer_image_name' => 'כותרת.pdf']);
    expect(end($this->generated)['spec']['template'])->not->toHaveKey('header_image')->toHaveKey('footer_image');

    // An engine before them: kept and shown, the built header and footer printed, no error.
    StudioFakes::engine(['healthz' => ['status' => 'ok', 'engine_version' => '0.5.3.3']]);
    Cache::forget('studio:docs-engine-version');
    $this->postJson(route('studio.templates.test', [$this->workspace, $template['id']]))->assertOk();
    expect(end($this->generated)['spec']['template'])->not->toHaveKeys(['header_image', 'footer_image'])
        ->and(array_keys((array) end($this->generated)['assets']))->not->toContain('studio_asset:footer_image')
        ->and($this->getJson(route('studio.templates.show', [$this->workspace, $template['id']]))->json('template.quick'))
        ->toMatchArray(['footer_image_name' => 'כותרת.pdf', 'images_available' => false]);

    $this->patchJson(route('studio.templates.update', [$this->workspace, $template['id']]), ['footer_image_asset_id' => (string) Str::uuid()])
        ->assertStatus(422)->assertJsonPath('errors.footer_image_asset_id.0', trans('studio.template.import.image_not_found'));
});

it('draws the preview again when a picture from a file changes, and never sends one to a template that has none', function () {
    $sourceId = ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent('כותרת.pdf', DocumentFixtures::pdf(1))])->json('source_id');
    $asset = fn () => $this->postJson(route('studio.templates.import.crop', $this->workspace), ['source_id' => $sourceId, 'page' => 1, 'header' => ['y0' => 0, 'y1' => 0.16]])->json('header.asset_id');
    $first = $asset();
    $second = $asset();
    Storage::put("studio/{$this->workspace->id}/templates/assets/{$second}.png", StudioFakes::png() . 'another picture');
    $preview = fn (array $fields) => $this->postJson(route('studio.templates.quick.preview', $this->workspace), ['org_name_he' => 'עיריית הדוגמה'] + $fields)->assertOk();

    $preview(['header_image_asset_id' => $first]);
    $preview(['header_image_asset_id' => $first]);
    $preview(['header_image_asset_id' => $second]);
    expect($this->generated)->toHaveCount(2);

    $preview([]);
    expect(end($this->generated)['spec']['template'])->not->toHaveKeys(['header_image', 'footer_image']);
});

it('counts reading a file against the same drawings as the preview, and a page read before costs none', function () {
    config(['studio.templates.preview_draws_per_minute' => 1]);
    $sourceId = ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent('כותרת.pdf', DocumentFixtures::pdf(3))])->assertOk()->json('source_id');

    ($this->analyze)(['source_id' => $sourceId, 'page' => 1])->assertOk();
    ($this->analyze)(['source_id' => $sourceId, 'page' => 2])->assertStatus(429)
        ->assertJsonPath('message', trans('studio.template.preview_busy'))->assertJsonPath('code', 'too_many_drawings');
    $this->postJson(route('studio.templates.import.crop', $this->workspace), ['source_id' => $sourceId, 'page' => 1, 'header' => ['y0' => 0, 'y1' => 0.2]])->assertStatus(429);
    expect($this->bands)->toHaveCount(1)->and($this->crops)->toBe([]);
});

it('leaves every template that takes nothing from a file exactly as it printed', function () {
    $id = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'רגילה', 'org_name_he' => 'עיריית הדוגמה'])->assertCreated()->json('template.id');
    $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();

    expect(end($this->generated)['spec']['template'])->not->toHaveKeys(['header_image', 'footer_image'])
        ->and(array_keys((array) end($this->generated)['assets']))->toBe([])
        ->and(StudioTemplate::findOrFail($id)->settings)->not->toHaveKeys(['header_image_path', 'footer_image_path']);
});

it('judges a file by its bytes, never its name, and never reads another workspace\'s file or picture', function () {
    $read = fn (string $name, string $bytes) => ($this->analyze)([], ['file' => UploadedFile::fake()->createWithContent($name, $bytes)]);
    $zip = tempnam(sys_get_temp_dir(), 'studio-zip');
    $archive = new ZipArchive();
    $archive->open($zip, ZipArchive::OVERWRITE);
    $archive->addFromString('readme.txt', 'not a Word file');
    $archive->close();
    $notWord = (string) file_get_contents($zip);
    unlink($zip);

    // Nothing at all, a drawing, a phone's photo and a zip that is not Word, whatever they are called.
    foreach ([
        'ריק.pdf' => '',
        'לוגו.png' => '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>',
        'צילום.jpg' => "\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic" . str_repeat("\x00", 64),
        'מסמך.docx' => $notWord,
    ] as $name => $bytes) {
        $read($name, $bytes)->assertStatus(422)->assertJsonPath('errors.file.0', trans('studio.template.import.unsupported'));
    }
    expect($this->bands)->toBe([]);

    // A picture called a PDF is a picture.
    $read('כותרת.pdf', StudioFakes::png())->assertOk()->assertJsonPath('kind', 'image')->assertJsonPath('format', 'png');
    expect(end($this->bands)['filename'])->toBe('source.png');

    // Another workspace's file is not there to read or cut, nor is an id that is not one.
    $sourceId = $read('כותרת.pdf', DocumentFixtures::pdf(1))->json('source_id');
    $other = $this->createUserWorkspace($this->user);
    StudioFakes::grant($other);
    $this->post(route('studio.templates.import.analyze', $other), ['source_id' => $sourceId], ['Accept' => 'application/json'])
        ->assertNotFound()->assertJsonPath('message', trans('studio.template.import.source_not_found'));
    $this->postJson(route('studio.templates.import.crop', $other), ['source_id' => $sourceId, 'page' => 1, 'header' => ['y0' => 0, 'y1' => 0.2]])
        ->assertNotFound()->assertJsonPath('message', trans('studio.template.import.source_not_found'));
    ($this->analyze)(['source_id' => '../../' . $sourceId])->assertNotFound()->assertJsonPath('message', trans('studio.template.import.source_not_found'));

    // Nor is a picture cut in another workspace, for a template or its preview.
    $asset = $this->postJson(route('studio.templates.import.crop', $this->workspace), ['source_id' => $sourceId, 'page' => 1, 'header' => ['y0' => 0, 'y1' => 0.2]])->json('header.asset_id');
    $this->postJson(route('studio.templates.quick', $other), ['name_he' => 'x', 'header_image_asset_id' => $asset])
        ->assertStatus(422)->assertJsonPath('errors.header_image_asset_id.0', trans('studio.template.import.image_not_found'));
    $this->postJson(route('studio.templates.quick.preview', $other), ['footer_image_asset_id' => $asset])
        ->assertStatus(422)->assertJsonPath('errors.footer_image_asset_id.0', trans('studio.template.import.image_not_found'));
});

it('says in Hebrew whatever fails on the way, the engine, its answer or the storage, never a 500', function () {
    config(['services.docs_engine.retries' => 0]);
    $pdf = fn () => ['file' => UploadedFile::fake()->createWithContent('x.pdf', DocumentFixtures::pdf(2))];
    $busy = trans('studio.template.import.busy');

    // The engine out of time (its own 504, or this side's wait), or away.
    $this->bandsAnswer = fn () => Http::response(['error' => ['code' => 'timeout', 'message' => 'deadline']], 504);
    ($this->analyze)([], $pdf())->assertStatus(503)->assertJsonPath('message', $busy);
    $this->bandsAnswer = fn () => throw new \Illuminate\Http\Client\ConnectionException('cURL error 28: Operation timed out');
    ($this->analyze)([], $pdf())->assertStatus(503)->assertJsonPath('message', $busy);

    // A page past the end of a file read for the first time.
    $this->bandsAnswer = fn () => Http::response(['error' => ['code' => 'bad_request', 'message' => 'page 9 is out of range']], 400);
    ($this->analyze)(['page' => 9], $pdf())->assertStatus(422)->assertJsonPath('message', trans('studio.template.import.page_not_found'));

    // An answer with no page to show.
    $this->bandsAnswer = fn () => Http::response(['engine_version' => '0.5.3.4', 'kind' => 'page', 'image' => ['png_b64' => 'not a picture']]);
    ($this->analyze)([], $pdf())->assertStatus(503)->assertJsonPath('message', $busy);

    // The storage failing: said the same, and reported.
    $this->bandsAnswer = null;
    $sourceId = ($this->analyze)([], $pdf())->assertOk()->json('source_id');
    $this->partialMock(\App\Service\Studio\StudioStorage::class, fn ($mock) => $mock->shouldReceive('put')->andThrow(new RuntimeException('S3 is down')));
    ($this->analyze)([], $pdf())->assertStatus(503)->assertJsonPath('message', $busy);
    $this->postJson(route('studio.templates.import.crop', $this->workspace), ['source_id' => $sourceId, 'page' => 1, 'header' => ['y0' => 0, 'y1' => 0.2]])
        ->assertStatus(503)->assertJsonPath('message', $busy);

    // The preview too: no pages and why, with what the builder offers.
    $this->partialMock(\App\Service\Studio\StudioTemplateRenderer::class, fn ($mock) => $mock->shouldReceive('sample')->andThrow(new RuntimeException('no picture')));
    $this->postJson(route('studio.templates.quick.preview', $this->workspace), ['org_name_he' => 'עיריית הדוגמה'])->assertStatus(503)
        ->assertJsonPath('message', trans('studio.template.preview_failed'))->assertJsonPath('code', 'unexpected')
        ->assertJsonPath('pages', [])->assertJsonPath('describe_available', false);

    // And the storage, before any drawing, when the preview reads a picture taken from a file.
    $this->partialMock(\App\Service\Studio\StudioTemplates::class, fn ($mock) => $mock->shouldReceive('draft')->andThrow(new RuntimeException('S3 is down')));
    $this->postJson(route('studio.templates.quick.preview', $this->workspace), ['org_name_he' => 'עיריית הדוגמה'])->assertStatus(503)
        ->assertJsonPath('message', trans('studio.template.preview_failed'));
});
