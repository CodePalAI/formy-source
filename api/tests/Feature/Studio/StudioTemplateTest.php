<?php

use App\Jobs\Studio\AnalyzeStudioTemplate;
use App\Jobs\Studio\RenderStudioTemplateThumbnail;
use App\Models\Studio\StudioTemplate;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;
use Illuminate\Support\Str;
use Tests\Support\CompoundFileBuilder;

/**
 * Templates: a Word file the organisation prints on, read by the engine into
 * pages and labelled parts with the region a form's content goes into; a
 * quick template from a few fields with a live preview; Formy's neutral one;
 * and their management. Nothing of one organisation unless it is the
 * workspace's own.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    $this->generated = [];
    $this->analyzed = [];
    $this->converted = [];

    StudioFakes::engine([
        // An engine that reads Word templates.
        'healthz' => ['status' => 'ok', 'engine_version' => '0.5.3.2+abc123'],
        'generate' => function (Request $request) {
            $this->generated[] = $request->data();

            return [
                'engine_version' => '0.5.4',
                'docx_b64' => base64_encode(DocumentFixtures::docx('טופס לדוגמה')),
                'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)),
                'page_count' => 1,
                'previews' => [['page' => 1, 'width' => 662, 'height' => 935, 'png_b64' => base64_encode(StudioFakes::png())]],
            ];
        },
        'template/analyze' => function (Request $request) {
            $this->analyzed[] = $request->data();

            // As engine 0.5.3.2 answers: the template's page size, page images at 110 dpi.
            return [
                'engine_version' => '0.5.3.2',
                'format' => 'docx', 'converted_from' => null, 'docx_b64' => null,
                'page_count' => 1,
                'page_size' => 'A4',
                'page' => ['width_pt' => 595.0, 'height_pt' => 842.0, 'orientation' => 'portrait'],
                'pages' => [['page' => 1, 'width' => 909, 'height' => 1286, 'png_b64' => base64_encode(StudioFakes::png())]],
                'parts' => [
                    ['id' => 'hdr', 'kind' => 'header', 'page' => 1, 'box' => [36.0, 20.0, 559.0, 110.0], 'label_he' => 'כותרת של הארגון'],
                    ['id' => 'ftr', 'kind' => 'footer', 'page' => 1, 'box' => ['x' => 0.06, 'y' => 0.93, 'w' => 0.88, 'h' => 0.05]],
                    ['id' => 'odd', 'kind' => 'stamp', 'page' => 1, 'box' => [400.0, 600.0, 500.0, 700.0]],
                    ['id' => 'off', 'kind' => 'header', 'page' => 3, 'box' => [0, 0, 10, 10]],
                    ['id' => 'b3', 'kind' => 'declaration', 'page' => 1, 'box' => [0.06, 0.6, 0.94, 0.7], 'label_he' => 'הצהרה'],
                    ['id' => 'b2', 'kind' => 'placeholder', 'page' => 1, 'box' => [0.06, 0.3, 0.94, 0.32], 'label_he' => 'סימון למיקום תוכן הטופס'],
                ],
                'insert_points' => [
                    ['id' => 'b1:before', 'kind' => 'paragraph', 'page' => 1, 'box' => [0.06, 0.15, 0.94, 0.17], 'label_he' => 'לפני "תאריך"'],
                    ['id' => 'b3:before', 'kind' => 'paragraph', 'page' => 1, 'box' => [0.06, 0.6, 0.94, 0.62], 'label_he' => 'לפני "הצהרה"'],
                    ['id' => 'end', 'kind' => 'body_end', 'page' => 1, 'box' => [0.06, 0.9, 0.94, 0.91], 'label_he' => 'בסוף המסמך'],
                ],
                'suggested_insert_at' => 'b3:before',
                'has_declaration' => true, 'has_signatures' => false,
                'suggested_region' => ['page' => 1, 'box' => [36.0, 130.0, 559.0, 760.0]],
                'warnings' => ['static_page_count: עמוד 1 מתוך 4'],
            ];
        },
        'convert' => function (Request $request) {
            $this->converted[] = $request->data();

            return ['engine_version' => '0.5.4', 'format' => $request['to'], 'output_b64' => base64_encode(DocumentFixtures::docx('תבנית'))];
        },
    ]);

    [$this->user, $this->workspace] = StudioFakes::actingMember();
});

function studioWordFile(string $name = 'מכתבים.docx', ?string $contents = null): UploadedFile
{
    return UploadedFile::fake()->createWithContent($name, $contents ?? DocumentFixtures::docx('מחלקת השירות', 'טלפון 03-0000000'));
}

it('lists the neutral template for a workspace with none, and draws its picture once', function () {
    Queue::fake([RenderStudioTemplateThumbnail::class]);

    $data = $this->getJson(route('studio.templates.index', $this->workspace))->assertOk()->json('data');
    $this->getJson(route('studio.templates.index', $this->workspace))->assertOk();

    expect($data)->toHaveCount(1)
        ->and($data[0])->toMatchArray(['name_he' => 'תבנית כללית', 'name' => 'תבנית כללית', 'kind' => 'formy', 'legacy' => false, 'is_default' => true, 'status' => 'ready', 'thumbnail_url' => null])
        ->and(array_keys($data[0]))->toContain('id', 'updated_at', 'created_at', 'settings', 'has_base_docx');
    Queue::assertPushed(RenderStudioTemplateThumbnail::class, 1);

    (new RenderStudioTemplateThumbnail($data[0]['id']))->handle(app(\App\Service\Studio\StudioTemplates::class));
    $template = StudioTemplate::findOrFail($data[0]['id']);
    expect($template->thumbnail_path)->toStartWith("studio/{$this->workspace->id}/templates/{$template->id}/thumbnail-")
        ->and($this->generated[0]['spec']['template'])->toMatchArray(['org_name' => '', 'form_code_prefix' => '', 'logo' => false, 'scan_box' => false, 'receipt_stamp' => false])
        ->and($this->getJson(route('studio.templates.index', $this->workspace))->json('data.0.thumbnail_url'))->not->toBeNull();
});

it('keeps a seeded organisation template as a quick one, its settings untouched', function () {
    StudioFakes::btlProfile($this->workspace);
    Artisan::call('studio:template', ['workspace' => $this->workspace->id]);
    $before = StudioTemplate::forWorkspace($this->workspace)->firstOrFail()->settings;

    $template = $this->getJson(route('studio.templates.index', $this->workspace))->assertOk()->json('data.0');

    expect($template)->toMatchArray(['kind' => 'quick', 'legacy' => true, 'status' => 'ready', 'is_default' => true, 'has_base_docx' => false])
        ->and(StudioTemplate::findOrFail($template['id'])->settings)->toBe($before)
        // Shown by its sample, never opened in the builder.
        ->and($this->getJson(route('studio.templates.show', [$this->workspace, $template['id']]))->json('template.quick'))->toBeNull();
});

describe('a Word template', function () {
    it('reads the file: pages, labelled parts and the suggested region', function () {
        Queue::fake([AnalyzeStudioTemplate::class]);

        $response = $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile(), 'name_he' => 'מכתב רשמי'], ['Accept' => 'application/json'])
            ->assertStatus(202);

        expect($response->json('template'))->toMatchArray(['name_he' => 'מכתב רשמי', 'kind' => 'word', 'status' => 'analyzing', 'is_default' => false, 'pages' => [], 'parts' => [], 'error_he' => null])
            ->and($response->json('message'))->toBe(trans('studio.template.uploaded'));

        $template = StudioTemplate::findOrFail($response->json('template.id'));
        Queue::assertPushed(AnalyzeStudioTemplate::class, fn (AnalyzeStudioTemplate $job) => $job->templateId === $template->id && $job->sourcePath === $template->source_path);
        (new AnalyzeStudioTemplate($template->id, $template->source_path))->handle(app(\App\Service\Studio\StudioTemplateAnalyzer::class));

        $shown = $this->getJson(route('studio.templates.show', [$this->workspace, $template->id]))->assertOk()->json('template');

        expect($shown['status'])->toBe('ready')
            ->and($shown['pages'])->toHaveCount(1)
            ->and($shown['pages'][0])->toMatchArray(['page' => 1, 'width' => 595, 'height' => 842])
            ->and($shown['pages'][0]['url'])->toBeString()
            ->and($shown['thumbnail_url'])->toBeString()
            ->and($shown['parts'])->toBe([
                ['id' => 'hdr', 'kind' => 'header', 'engine_kind' => 'header', 'kind_source' => 'engine', 'applied' => true, 'roles' => [], 'page' => 1, 'box' => ['x' => 0.0605, 'y' => 0.0238, 'w' => 0.8790, 'h' => 0.1069], 'label_he' => 'כותרת עליונה', 'block_kind' => null, 'letterhead' => false, 'group' => null, 'group_kind' => null],
                ['id' => 'ftr', 'kind' => 'footer', 'engine_kind' => 'footer', 'kind_source' => 'engine', 'applied' => true, 'roles' => [], 'page' => 1, 'box' => ['x' => 0.06, 'y' => 0.93, 'w' => 0.88, 'h' => 0.05], 'label_he' => 'כותרת תחתונה', 'block_kind' => null, 'letterhead' => false, 'group' => null, 'group_kind' => null],
                ['id' => 'odd', 'kind' => 'fixed_text', 'engine_kind' => 'fixed_text', 'kind_source' => 'engine', 'applied' => true, 'roles' => ['declaration', 'signatures', 'fixed_text'], 'page' => 1, 'box' => ['x' => 0.6723, 'y' => 0.7126, 'w' => 0.1681, 'h' => 0.1188], 'label_he' => 'טקסט קבוע', 'block_kind' => null, 'letterhead' => false, 'group' => null, 'group_kind' => null],
                ['id' => 'b3', 'kind' => 'declaration', 'engine_kind' => 'declaration', 'kind_source' => 'engine', 'applied' => true, 'roles' => ['declaration', 'signatures', 'fixed_text'], 'page' => 1, 'box' => ['x' => 0.06, 'y' => 0.6, 'w' => 0.88, 'h' => 0.1], 'label_he' => 'הצהרה', 'block_kind' => null, 'letterhead' => false, 'group' => null, 'group_kind' => null],
                // A marker for the content keeps its own role.
                ['id' => 'b2', 'kind' => 'placeholder', 'engine_kind' => 'placeholder', 'kind_source' => 'engine', 'applied' => true, 'roles' => ['declaration', 'signatures', 'fixed_text'], 'page' => 1, 'box' => ['x' => 0.06, 'y' => 0.3, 'w' => 0.88, 'h' => 0.02], 'label_he' => 'סימון למיקום תוכן הטופס', 'block_kind' => null, 'letterhead' => false, 'group' => null, 'group_kind' => null],
            ])
            ->and($shown['notes_he'])->toBe(['בתבנית כתוב "עמוד 1 מתוך 4" כטקסט קבוע, ולכן הוא לא יתעדכן בטופס חדש. כדאי להחליף אותו בשדה מספור עמודים ב-Word.'])
            // A letterhead: the free space where the engine puts the content (before its declaration), under the header.
            ->and($shown['layout'])->toBe('letterhead')
            ->and($shown['suggested_region'])->toBe(['page' => 1, 'box' => ['x' => 0.06, 'y' => 0.1357, 'w' => 0.88, 'h' => 0.4593]])
            ->and($shown['warnings'])->toBe([['code' => 'static_page_count', 'text_he' => 'בתבנית כתוב "עמוד 1 מתוך 4" כטקסט קבוע, ולכן הוא לא יתעדכן בטופס חדש. כדאי להחליף אותו בשדה מספור עמודים ב-Word.', 'part_id' => null, 'action' => 'none', 'level' => 'warning']])
            ->and($shown['content_region'])->toBeNull()
            ->and($this->analyzed)->toHaveCount(1)
            ->and($this->analyzed[0])->toHaveKey('input_b64');
    });

    it('converts a DOC to DOCX before reading it, and prints on the DOCX', function () {
        $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile('ישן.doc', CompoundFileBuilder::wordDocument(['מחלקת השירות']))], ['Accept' => 'application/json'])
            ->assertStatus(202);

        $template = StudioTemplate::forWorkspace($this->workspace)->where('kind', 'word')->firstOrFail();

        expect($template->status)->toBe('ready')
            ->and($template->name)->toBe('ישן')
            ->and($template->source_format)->toBe('doc')
            ->and($this->converted)->toHaveCount(1)
            ->and($this->converted[0]['to'])->toBe('docx')
            ->and($template->base_docx_path)->toEndWith('/template.docx')
            ->and(Storage::get($template->base_docx_path))->toStartWith("PK\x03\x04");
    });

    it('shows the pages alone when the engine does not analyse templates yet', function () {
        StudioFakes::engine(['template/analyze' => fn () => Http::response(['detail' => 'Not Found'], 404)]);

        $id = $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile()], ['Accept' => 'application/json'])
            ->assertStatus(202)->json('template.id');
        $shown = $this->getJson(route('studio.templates.show', [$this->workspace, $id]))->json('template');

        expect($shown['status'])->toBe('ready')
            ->and($shown['pages'])->toHaveCount(1)
            ->and($shown['parts'])->toBe([])
            ->and($shown['suggested_region'])->toBeNull();
    });

    it('says in Hebrew why a file could not be read', function () {
        StudioFakes::engine(['template/analyze' => fn () => Http::response(['error' => ['code' => 'corrupt_input', 'message' => 'bad zip']], 422)]);

        $id = $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile()], ['Accept' => 'application/json'])
            ->assertStatus(202)->json('template.id');
        $shown = $this->getJson(route('studio.templates.show', [$this->workspace, $id]))->json('template');

        // The page's title says it could not be read; its reason is the next step only (FR3-02).
        expect($shown['status'])->toBe('failed')
            ->and($shown['error_he'])->toBe('נסו לשמור את הקובץ שוב כ-DOCX ולהעלות אותו מחדש.');
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertStatus(422)
            ->assertJsonPath('message', trans('studio.template.failed'));
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['part_id' => 'hdr']])->assertStatus(422)
            ->assertJsonPath('message', trans('studio.template.failed'));
    });

    it('says a reading that failed for a moment is ours and passes, not again that the file could not be read', function () {
        StudioFakes::engine(['template/analyze' => fn () => Http::response(['error' => ['code' => 'unavailable', 'message' => 'busy']], 503)]);

        $id = $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile()], ['Accept' => 'application/json'])
            ->assertStatus(202)->json('template.id');

        expect($this->getJson(route('studio.templates.show', [$this->workspace, $id]))->json('template.error_he'))
            ->toBe('זו תקלה זמנית אצלנו. העלו את הקובץ שוב בעוד כמה דקות.');
    });

    it('takes only a Word file, judged by its bytes', function () {
        $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile('טופס.docx', DocumentFixtures::pdf(1))], ['Accept' => 'application/json'])
            ->assertStatus(422)->assertJsonPath('errors.file.0', trans('studio.template.word_only'));
        $this->post(route('studio.templates.word', $this->workspace), [], ['Accept' => 'application/json'])
            ->assertStatus(422)->assertJsonPath('errors.file.0', trans('studio.template.no_file'));

        expect(StudioTemplate::forWorkspace($this->workspace)->where('kind', 'word')->count())->toBe(0);
    });

    it('takes a content region as a part or a box, and generates into it', function () {
        $id = $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile()], ['Accept' => 'application/json'])->json('template.id');

        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['part_id' => 'nope']])
            ->assertStatus(422)->assertJsonPath('errors.content_region.0', trans('studio.template.region_not_found'));
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['page' => 1, 'box' => ['x' => 0.5, 'y' => 0.5, 'w' => 0.6, 'h' => 0.2]]])
            ->assertStatus(422)->assertJsonPath('errors.content_region.0', trans('studio.template.region_invalid'));
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['page' => 2, 'box' => ['x' => 0.1, 'y' => 0.1, 'w' => 0.5, 'h' => 0.5]]])
            ->assertStatus(422);

        $region = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['page' => 1, 'box' => ['x' => 0.1, 'y' => 0.12, 'w' => 0.8, 'h' => 0.6]]])
            ->assertOk()->json('template.content_region');
        expect($region)->toBe(['page' => 1, 'box' => ['x' => 0.1, 'y' => 0.12, 'w' => 0.8, 'h' => 0.6]]);

        // A region drawn goes out as the engine's first place at or after its top.
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk()->assertJsonPath('pages.0.page', 1);
        $sent = end($this->generated);
        expect($sent['insert_at'])->toBe('b1:before')
            // The template's own declaration stays; the form brings none, and keeps its signatures.
            ->and($sent['spec']['declaration'])->toBeNull()
            ->and($sent['spec']['signatures'])->not->toBe([])
            ->and($sent['template_b64'])->toBe(base64_encode(Storage::get(StudioTemplate::findOrFail($id)->base_docx_path)))
            ->and($sent['spec']['template']['logo'])->toBeFalse()
            ->and($sent['spec']['template']['org_name'])->toBe('');

        $part = $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['part_id' => 'ftr']])
            ->assertOk()->json('template.content_region');
        expect($part)->toBe(['part_id' => 'ftr', 'page' => 1, 'box' => ['x' => 0.06, 'y' => 0.93, 'w' => 0.88, 'h' => 0.05]]);
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
        expect(end($this->generated)['insert_at'])->toBe('end');

        // A part the engine can put the content before.
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['part_id' => 'b3']])->assertOk();
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
        expect(end($this->generated)['insert_at'])->toBe('b3:before');

        // Back to the region the analysis suggested: the engine's own choice.
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => null])->assertOk()->assertJsonPath('template.content_region', null);
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
        expect(end($this->generated))->not->toHaveKey('insert_at');
    });

    it('takes a rendering the engine\'s template check failed for a failed rendering, never a form', function () {
        $id = $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile()], ['Accept' => 'application/json'])->json('template.id');
        StudioFakes::engine(['generate' => fn () => [
            'engine_version' => '0.5.3.2', 'docx_b64' => base64_encode(DocumentFixtures::docx('x')), 'page_count' => 1,
            'previews' => [['page' => 1, 'width' => 909, 'height' => 1286, 'png_b64' => base64_encode(StudioFakes::png())]],
            'template' => ['insert_at' => 'b3:before', 'check' => ['ok' => false, 'problems' => ['word/header1.xml changed']]],
        ]]);

        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertStatus(503)->assertJsonPath('pages', []);
        expect(fn () => app(\App\Service\Studio\StudioTemplateRenderer::class)->generate(StudioTemplate::findOrFail($id), ['title' => 'x', 'sections' => []]))
            ->toThrow(\App\Service\Studio\Engine\DocsEngineException::class)
            ->and(trans('studio.template.check_failed', [], 'he'))->toStartWith('לא הצלחנו להכניס את הטופס לתבנית');
    });

    it('reads a replaced file again and forgets the region chosen in the old one', function () {
        $id = $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile()], ['Accept' => 'application/json'])->json('template.id');
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['part_id' => 'hdr']])->assertOk();
        $old = StudioTemplate::findOrFail($id)->source_path;

        Queue::fake([AnalyzeStudioTemplate::class]);
        $replaced = $this->post(route('studio.templates.file', [$this->workspace, $id]), ['file' => studioWordFile('חדש.docx')], ['Accept' => 'application/json'])
            ->assertStatus(202)->json('template');

        expect($replaced)->toMatchArray(['status' => 'analyzing', 'content_region' => null, 'pages' => [], 'parts' => []])
            ->and(StudioTemplate::findOrFail($id)->source_path)->not->toBe($old);

        // The analysis of the file before lands nowhere.
        (new AnalyzeStudioTemplate($id, $old))->handle(app(\App\Service\Studio\StudioTemplateAnalyzer::class));
        expect(StudioTemplate::findOrFail($id)->status)->toBe('analyzing');

        $quick = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'מהירה'])->json('template.id');
        $this->post(route('studio.templates.file', [$this->workspace, $quick]), ['file' => studioWordFile()], ['Accept' => 'application/json'])
            ->assertStatus(422)->assertJsonPath('message', trans('studio.template.not_word'));
    });

    it('waits for the file to be read before generating in it', function () {
        Queue::fake([AnalyzeStudioTemplate::class]);
        $id = $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile()], ['Accept' => 'application/json'])->json('template.id');

        $this->postJson(route('studio.generate', $this->workspace), ['template_id' => $id, 'messages' => [['role' => 'user', 'content' => 'טופס בקשה']]])
            ->assertStatus(409)->assertJsonPath('message', trans('studio.template.analyzing'));
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertStatus(409);
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['part_id' => 'hdr']])->assertStatus(409);
    });
});

describe('a quick template', function () {
    it('previews the fields as they are typed, and draws the same fields once', function () {
        $logo = $this->post(route('studio.templates.assets', $this->workspace), ['file' => UploadedFile::fake()->createWithContent('logo.png', StudioFakes::png())], ['Accept' => 'application/json'])
            ->assertStatus(201);
        expect($logo->json('asset_id'))->toBeString()->and($logo->json('url'))->toBeString();

        $fields = [
            'org_name_he' => 'עיריית הדוגמה',
            'lines' => ['אגף הרווחה', '  ', 'טלפון 03-0000000'],
            'footer_he' => 'רחוב הדוגמה 1',
            'declaration_he' => 'אני מצהיר/ה כי הפרטים נכונים.',
            'logo_asset_id' => $logo->json('asset_id'),
        ];
        $pages = $this->postJson(route('studio.templates.quick.preview', $this->workspace), $fields)->assertOk()->json('pages');
        $this->postJson(route('studio.templates.quick.preview', $this->workspace), $fields)->assertOk();

        expect($pages)->toHaveCount(1)
            ->and($pages[0])->toMatchArray(['page' => 1, 'width' => 596, 'height' => 842])
            ->and($pages[0]['url'])->toStartWith('data:image/png;base64,')
            ->and($this->generated)->toHaveCount(1)
            ->and($this->generated[0]['spec']['template'])->toMatchArray([
                'org_name' => 'עיריית הדוגמה',
                'administration_lines' => ['אגף הרווחה', 'טלפון 03-0000000'],
                'footer_note' => 'רחוב הדוגמה 1',
                'form_code_prefix' => '',
                'gender_note' => '',
                'logo' => 'studio_asset:new_logo',
                'logo_alt' => 'סמל עיריית הדוגמה',
            ])
            ->and($this->generated[0]['spec']['declaration'])->toBe('אני מצהיר/ה כי הפרטים נכונים.')
            ->and(((array) $this->generated[0]['assets'])['studio_asset:new_logo']['b64'])->toBe(base64_encode(StudioFakes::png()))
            ->and($this->generated[0])->not->toHaveKey('template_b64');
    });

    it('is made from the fields, with a picture, and opens in the builder as it is', function () {
        $template = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'מכתבי העירייה', 'org_name_he' => 'עיריית הדוגמה', 'lines' => ['אגף הרווחה']])
            ->assertStatus(201)->json('template');

        expect($template)->toMatchArray(['name_he' => 'מכתבי העירייה', 'kind' => 'quick', 'status' => 'ready', 'is_default' => false])
            ->and($template['thumbnail_url'])->toBeString()
            ->and($template['pages'])->toHaveCount(1)
            ->and($template['quick'])->toMatchArray(['org_name_he' => 'עיריית הדוגמה', 'lines' => ['אגף הרווחה'], 'logo_asset_id' => null, 'logo_url' => null]);

        $changed = $this->patchJson(route('studio.templates.update', [$this->workspace, $template['id']]), ['org_name_he' => 'עיריית המופת', 'footer_he' => 'רחוב 2'])
            ->assertOk()->json('template');
        expect($changed['quick'])->toMatchArray(['org_name_he' => 'עיריית המופת', 'lines' => ['אגף הרווחה'], 'footer_he' => 'רחוב 2'])
            // Its picture drawn again in the new fields.
            ->and(end($this->generated)['spec']['template'])->toMatchArray(['org_name' => 'עיריית המופת', 'footer_note' => 'רחוב 2']);

        $this->postJson(route('studio.templates.quick', $this->workspace), ['org_name_he' => 'בלי שם'])
            ->assertStatus(422)->assertJsonPath('errors.name_he.0', trans('studio.template.name_required'));
        $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'x', 'logo_asset_id' => (string) Str::uuid()])
            ->assertStatus(422)->assertJsonPath('errors.logo_asset_id.0', trans('studio.template.logo_not_found'));
        $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'x', 'lines' => ['1', '2', '3', '4', '5']])
            ->assertStatus(422)->assertJsonPath('errors.lines.0', trans('studio.template.lines_too_many', ['count' => 4]));
    });

    it('takes only a PNG or JPG logo of up to 2 MB, judged by its bytes', function () {
        $this->post(route('studio.templates.assets', $this->workspace), ['file' => UploadedFile::fake()->createWithContent('logo.png', DocumentFixtures::pdf(1))], ['Accept' => 'application/json'])
            ->assertStatus(422)->assertJsonPath('errors.file.0', trans('studio.template.logo_only_image'));
        $this->post(route('studio.templates.assets', $this->workspace), ['file' => UploadedFile::fake()->create('big.png', 3000, 'image/png')], ['Accept' => 'application/json'])
            ->assertStatus(422)->assertJsonPath('errors.file.0', trans('studio.template.logo_too_large'));
    });

    it('shows a template on a sample form full enough to read it by: three sections, the declaration and the signature', function () {
        $this->postJson(route('studio.templates.quick.preview', $this->workspace), ['org_name_he' => 'עיריית הדוגמה'])->assertOk();
        $spec = end($this->generated)['spec'];
        $labels = fn (array $section) => collect($section['rows'])->flatten(1)->pluck('label')->all();

        expect(array_column($spec['sections'], 'title'))->toBe(['פרטי הפונה', 'פרטי הבקשה', 'מסמכים מצורפים'])
            ->and($labels($spec['sections'][0]))->toBe(['שם פרטי', 'שם משפחה', 'מספר זהות', 'טלפון נייד', 'כתובת מגורים', 'דואר אלקטרוני'])
            ->and($labels($spec['sections'][1]))->toBe(['תאריך הבקשה', 'סכום מבוקש', 'אופן קבלת התשובה', 'תיאור הבקשה'])
            ->and($spec['sections'][2]['rows'][0][0])->toMatchArray(['type' => 'checkboxes', 'options' => ['צילום תעודת זהות', 'אישור ניהול חשבון', 'מסמכים רפואיים', 'אחר']])
            ->and($spec['declaration'])->toBe('default')
            ->and($spec['signatures'])->toBe([['role' => 'חתימת הפונה']]);
    });

    it('says so in Hebrew when the engine cannot draw the preview now', function () {
        StudioFakes::engine(['generate' => fn () => Http::response(['error' => ['code' => 'busy']], 503)]);

        $this->postJson(route('studio.templates.quick.preview', $this->workspace), ['org_name_he' => 'עיריית הדוגמה'])
            ->assertStatus(503)
            ->assertJsonPath('message', trans('studio.template.preview_failed'))
            ->assertJsonPath('pages', []);
    });
});

describe('the quick builder\'s style', function () {
    // Every style field, as the "רשמי" preset sets them.
    $formal = fn () => [
        'header_layout' => 'classic', 'logo_size' => 'medium', 'receipt_stamp' => true, 'scan_box' => true,
        'accent' => '#374151', 'font' => 'times', 'numbering' => 'badge', 'section_boxes' => true,
        'applicant_signature' => true, 'page_numbers' => true, 'form_number' => true, 'form_code_prefix' => 'בל/',
        'gender_note' => true, 'preset' => 'formal',
    ];
    $styleEngine = function () {
        StudioFakes::engine(['healthz' => ['status' => 'ok', 'engine_version' => '0.5.3.3+def456']]);
        \Illuminate\Support\Facades\Cache::forget('studio:docs-engine-version');
    };

    it('keeps every choice, returns it as it prints, and a template that never chose one as it always printed', function () use ($formal) {
        $plain = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'רגילה'])->assertStatus(201)->json('template.quick');
        $chosen = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'רשמית'] + $formal())->assertStatus(201)->json('template');

        expect($plain)->toMatchArray([
            'header_layout' => 'classic', 'logo_size' => 'medium', 'accent' => null, 'font' => 'arial', 'numbering' => 'badge',
            'section_boxes' => true, 'page_numbers' => false, 'form_number' => true, 'receipt_stamp' => false, 'scan_box' => false,
            'applicant_signature' => true, 'gender_note' => false, 'form_code_prefix' => '', 'preset' => null, 'styles_available' => false,
        ])
            ->and($chosen['quick'])->toMatchArray($formal())
            ->and(StudioTemplate::findOrFail($chosen['id'])->settings['gender_note'])->toBe(trans('studio.template.gender_note_text', [], 'he'));

        // A change leaves the rest as it is; a choice taken off goes back to the default.
        $changed = $this->patchJson(route('studio.templates.update', [$this->workspace, $chosen['id']]), [
            'header_layout' => 'split', 'accent' => '#1D4ED8', 'gender_note' => false, 'preset' => null, 'font' => null,
        ])->assertOk()->json('template.quick');

        expect($changed)->toMatchArray([
            'header_layout' => 'split', 'accent' => '#1d4ed8', 'gender_note' => false, 'preset' => null, 'font' => 'arial',
            'receipt_stamp' => true, 'page_numbers' => true, 'form_code_prefix' => 'בל/',
        ])
            ->and(StudioTemplate::findOrFail($chosen['id'])->settings)->not->toHaveKeys(['gender_note', 'preset', 'font']);
    });

    it('refuses a choice outside its list, in Hebrew', function () {
        foreach (['header_layout' => 'wide', 'logo_size' => 'xl', 'accent' => '#ff0000', 'font' => 'david', 'numbering' => 'roman', 'preset' => 'loud', 'page_numbers' => 'maybe'] as $field => $value) {
            $this->postJson(route('studio.templates.quick.preview', $this->workspace), [$field => $value])
                ->assertStatus(422)->assertJsonPath("errors.{$field}.0", trans('studio.template.option_invalid'));
        }
        $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'x', 'form_code_prefix' => str_repeat('א', 13)])
            ->assertStatus(422)->assertJsonPath('errors.form_code_prefix.0', trans('studio.template.prefix_too_long', ['max' => 12]));
    });

    it('sends the style only to an engine that draws it, and the rest as before on any engine', function () use ($formal, $styleEngine) {
        $style = ['header_layout' => 'classic', 'logo_size' => 'medium', 'accent' => '#374151', 'font' => 'times', 'numbering' => 'badge', 'section_boxes' => true, 'page_numbers' => true, 'form_number' => true];

        // 0.5.3.2: today's keys only; the stamps, prefix and note are its own.
        $this->postJson(route('studio.templates.quick.preview', $this->workspace), $formal())->assertOk()->assertJsonPath('styles_available', false);
        $sent = end($this->generated)['spec']['template'];
        expect($sent)->toMatchArray(['receipt_stamp' => true, 'scan_box' => true, 'form_code_prefix' => 'בל/', 'gender_note' => trans('studio.template.gender_note_text', [], 'he')])
            ->and(array_intersect_key($sent, $style + ['preset' => 1, 'applicant_signature' => 1]))->toBe([]);

        // 0.5.3.3: the style too, and whether the applicant signs; never the preset, which is this side's.
        $styleEngine();
        $this->postJson(route('studio.templates.quick.preview', $this->workspace), $formal())->assertOk()->assertJsonPath('styles_available', true);
        $sent = end($this->generated)['spec']['template'];
        expect($sent)->toMatchArray($style + ['applicant_signature' => true])
            ->and($sent)->not->toHaveKey('preset');

        // A template that never chose a style is sent none: it prints as it always did.
        $this->postJson(route('studio.templates.quick.preview', $this->workspace), ['org_name_he' => 'עיריית הדוגמה'])->assertOk();
        expect(array_intersect_key(end($this->generated)['spec']['template'], $style))->toBe([]);
    });

    it('draws the preview again for every change the builder makes, and only then', function () use ($formal, $styleEngine) {
        $styleEngine();
        $preview = fn (array $fields) => $this->postJson(route('studio.templates.quick.preview', $this->workspace), $fields)->assertOk();

        $preview($formal());
        $preview($formal());
        expect($this->generated)->toHaveCount(1);

        $changes = [
            'header_layout' => 'centered', 'logo_size' => 'large', 'receipt_stamp' => false, 'scan_box' => false, 'accent' => '#0f766e',
            'font' => 'arial', 'numbering' => 'plain', 'section_boxes' => false, 'applicant_signature' => false, 'page_numbers' => false,
            'form_number' => false, 'form_code_prefix' => 'ט/', 'gender_note' => false,
        ];
        foreach ($changes as $field => $value) {
            $before = count($this->generated);
            $preview([$field => $value] + $formal());
            expect(count($this->generated))->toBe($before + 1, $field);
        }

        // The preset alone draws nothing new: it is the builder's label, never drawn.
        $before = count($this->generated);
        $preview(['preset' => 'modern'] + $formal());
        expect(count($this->generated))->toBe($before);
    });

    it('drops the applicant\'s closing signature when the template says so, and keeps a section\'s own signer', function () use ($formal, $styleEngine) {
        $this->postJson(route('studio.templates.quick.preview', $this->workspace), ['applicant_signature' => false] + $formal())->assertOk();
        expect(end($this->generated)['spec']['signatures'])->toBe([])
            ->and(end($this->generated)['spec']['template'])->not->toHaveKey('applicant_signature');

        // An engine that draws it is told so: a declaration would otherwise bring an applicant's row back.
        $styleEngine();
        $this->postJson(route('studio.templates.quick.preview', $this->workspace), ['applicant_signature' => false] + $formal())->assertOk();
        expect(end($this->generated)['spec']['signatures'])->toBe([])
            ->and(end($this->generated)['spec']['template']['applicant_signature'])->toBeFalse();

        $id = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'בלי חתימת מבקש', 'applicant_signature' => false])->json('template.id');
        $template = StudioTemplate::findOrFail($id);
        $generator = app(\App\Service\Studio\StudioFormGenerator::class);
        $spec = $generator->normalize([
            'title' => 'בקשה', 'sections' => [
                ['n' => 1, 'title' => 'פרטים', 'signer' => null, 'rows' => [[['type' => 'text', 'label' => 'שם מלא']]]],
                ['n' => 2, 'title' => 'אישור ממונה', 'signer' => 'ממונה ישיר', 'rows' => [[['type' => 'textarea', 'label' => 'הערות']]]],
            ], 'signatures' => [['role' => 'המבקש'], ['role' => 'ממונה ישיר']],
        ], $generator->settings($template));

        expect($spec['signatures'])->toBe([])
            ->and($spec['sections'][1]['signer'])->toBe('ממונה ישיר')
            // The model is never told how the template looks.
            ->and($generator->settings(StudioTemplate::findOrFail($this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'x'] + $formal())->json('template.id'))))
            ->not->toHaveKeys(['header_layout', 'accent', 'font', 'preset']);
    });

    it('passes on where the engine drew each group, when it says so', function () {
        StudioFakes::engine(['generate' => fn () => [
            'engine_version' => '0.5.3.3', 'docx_b64' => base64_encode(DocumentFixtures::docx('x')), 'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)), 'page_count' => 1,
            'previews' => [['page' => 1, 'width' => 662, 'height' => 935, 'png_b64' => base64_encode(StudioFakes::png())]],
            'regions' => [
                ['kind' => 'header', 'page' => 1, 'box' => [0.05, 0.02, 0.95, 0.12]],
                ['kind' => 'body', 'page' => 1, 'box' => ['x' => 0.05, 'y' => 0.14, 'w' => 0.9, 'h' => 0.6]],
                ['kind' => 'stamp', 'page' => 1, 'box' => [0, 0, 1, 1]],
            ],
        ]]);

        $parts = $this->postJson(route('studio.templates.quick.preview', $this->workspace), ['org_name_he' => 'עיריית הדוגמה'])->assertOk()->json('parts');

        expect($parts)->toBe([
            ['kind' => 'header', 'page' => 1, 'box' => ['x' => 0.05, 'y' => 0.02, 'w' => 0.9, 'h' => 0.1]],
            ['kind' => 'body', 'page' => 1, 'box' => ['x' => 0.05, 'y' => 0.14, 'w' => 0.9, 'h' => 0.6]],
        ]);
    });

    it('counts the engine\'s drawings against a person\'s previews, never an answer from the cache', function () use ($styleEngine) {
        $id = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'שמורה', 'org_name_he' => 'עירייה שמורה'])->json('template.id');
        $this->generated = [];
        config(['studio.templates.preview_draws_per_minute' => 3]);
        $preview = fn (string $name) => $this->postJson(route('studio.templates.quick.preview', $this->workspace), ['org_name_he' => $name]);

        foreach (['עירייה א', 'עירייה ב', 'עירייה ג'] as $name) {
            $preview($name)->assertOk();
        }
        // The three preset thumbnails, and any state seen before, again: from the cache, free.
        foreach (['עירייה א', 'עירייה ב', 'עירייה ג', 'עירייה א'] as $name) {
            $preview($name)->assertOk();
        }
        expect($this->generated)->toHaveCount(3);

        $busy = $preview('עירייה ד')->assertStatus(429)
            ->assertJsonPath('message', trans('studio.template.preview_busy'))
            ->assertJsonPath('code', 'too_many_drawings')
            ->assertJsonPath('pages', []);
        expect((int) $busy->headers->get('Retry-After'))->toBeGreaterThan(0)
            ->and($this->generated)->toHaveCount(3);

        // A saved template's sample answers from the cache while it is the same drawing;
        // one the engine must draw again (a new engine version) counts the same drawings.
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
        $styleEngine();
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertStatus(429);
    });

    it('reads and sends an accent the builder offered before as the one it became', function () use ($styleEngine) {
        $styleEngine();
        $id = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'מינימלית', 'accent' => '#94A3B8'])->assertStatus(201)->json('template.id');
        expect(StudioTemplate::findOrFail($id)->settings['accent'])->toBe('#64748b');

        // One kept before the change, as it was stored.
        $template = StudioTemplate::findOrFail($id);
        $template->settings = ['accent' => '#94a3b8'] + (array) $template->settings;
        $template->save();

        expect($this->getJson(route('studio.templates.show', [$this->workspace, $id]))->json('template.quick.accent'))->toBe('#64748b');
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertOk();
        expect(end($this->generated)['spec']['template']['accent'])->toBe('#64748b');
    });

    it('leaves the organisation\'s own template exactly as it printed', function () use ($styleEngine) {
        $styleEngine();
        Artisan::call('studio:template', ['workspace' => $this->workspace->id]);
        $legacy = StudioTemplate::forWorkspace($this->workspace)->whereNull('kind')->firstOrFail();

        $this->postJson(route('studio.templates.test', [$this->workspace, $legacy->id]))->assertOk();
        expect(array_intersect_key(end($this->generated)['spec']['template'], array_flip(StudioTemplate::STYLE_KEYS)))->toBe([])
            ->and($this->getJson(route('studio.templates.show', [$this->workspace, $legacy->id]))->json('template.quick'))->toBeNull();
    });
});

describe('managing templates', function () {
    it('keeps exactly one default: set, duplicate, delete', function () {
        $neutral = $this->getJson(route('studio.templates.index', $this->workspace))->json('data.0.id');
        $first = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'ראשונה'])->json('template.id');
        $second = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'שנייה'])->json('template.id');

        $this->patchJson(route('studio.templates.update', [$this->workspace, $first]), ['is_default' => true])->assertOk()->assertJsonPath('template.is_default', true);
        expect(StudioTemplate::forWorkspace($this->workspace)->where('is_default', true)->pluck('id')->all())->toBe([$first]);

        $copy = $this->postJson(route('studio.templates.duplicate', [$this->workspace, $first]))->assertStatus(201)->json('template');
        expect($copy)->toMatchArray(['name_he' => 'עותק של ראשונה', 'is_default' => false, 'kind' => 'quick']);

        StudioTemplate::whereKey($second)->update(['created_at' => now()->addMinute()]);
        $this->deleteJson(route('studio.templates.destroy', [$this->workspace, $first]))->assertNoContent();
        expect(StudioTemplate::forWorkspace($this->workspace)->where('is_default', true)->pluck('id')->all())->toBe([$second]);

        foreach ([$neutral, $copy['id']] as $id) {
            $this->deleteJson(route('studio.templates.destroy', [$this->workspace, $id]))->assertNoContent();
        }
        $this->deleteJson(route('studio.templates.destroy', [$this->workspace, $second]))
            ->assertStatus(409)->assertJsonPath('message', trans('studio.template.only_template'));
    });

    it('renames, and refuses an empty name', function () {
        $id = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'ישנה'])->json('template.id');

        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['name_he' => '  חדשה  '])->assertOk()->assertJsonPath('template.name_he', 'חדשה');
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['name_he' => '   '])->assertStatus(422);
        $this->patchJson(route('studio.templates.update', [$this->workspace, $id]), ['content_region' => ['part_id' => 'hdr']])
            ->assertStatus(422)->assertJsonPath('message', trans('studio.template.region_word_only'));
    });

    it('never shows or changes another workspace\'s template', function () {
        $id = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'שלנו'])->json('template.id');
        $other = $this->createUserWorkspace($this->user);
        StudioFakes::grant($other);

        $this->getJson(route('studio.templates.show', [$other, $id]))->assertNotFound();
        $this->patchJson(route('studio.templates.update', [$other, $id]), ['name_he' => 'שלהם'])->assertNotFound();
        $this->deleteJson(route('studio.templates.destroy', [$other, $id]))->assertNotFound();
        $this->postJson(route('studio.templates.duplicate', [$other, $id]))->assertNotFound();
        $this->getJson('/studio/' . $other->id . '/templates/not-a-uuid')->assertNotFound();

        expect(StudioTemplate::findOrFail($id)->name)->toBe('שלנו');
    });

    it('generates a form in a quick template with its own logo and nothing of another organisation', function () {
        $asset = $this->post(route('studio.templates.assets', $this->workspace), ['file' => UploadedFile::fake()->createWithContent('logo.jpg', "\xFF\xD8\xFF\xE0" . str_repeat('x', 64))], ['Accept' => 'application/json'])
            ->json('asset_id');
        $id = $this->postJson(route('studio.templates.quick', $this->workspace), ['name_he' => 'עירייה', 'org_name_he' => 'עיריית הדוגמה', 'logo_asset_id' => $asset, 'logo_alt_he' => 'סמל העירייה'])
            ->json('template.id');

        $template = StudioTemplate::findOrFail($id);
        $sent = app(\App\Service\Studio\StudioTemplateRenderer::class)->generate($template, ['title' => 'בקשה', 'sections' => [], 'form_code' => '1234']);

        $request = end($this->generated);
        expect($sent['docx_b64'])->toBeString()
            ->and($request['spec']['form_code'])->toBe('טופס 1234')
            ->and($request['spec']['template'])->toMatchArray(['org_name' => 'עיריית הדוגמה', 'logo' => 'studio_asset:new_logo', 'logo_alt' => 'סמל העירייה', 'form_code_prefix' => ''])
            ->and(json_encode($request, JSON_UNESCAPED_UNICODE))->not->toContain('ביטוח')->not->toContain('בל/');
    });
});

describe('on an engine before Word templates', function () {
    it('says a Word template is coming, stores nothing, and keeps quick templates working', function () {
        $id = $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile()], ['Accept' => 'application/json'])->json('template.id');

        // The deploy kept the engine before (0.5.3.1).
        StudioFakes::engine(['healthz' => ['status' => 'ok', 'engine_version' => '0.5.3.1']]);
        \Illuminate\Support\Facades\Cache::forget('studio:docs-engine-version');
        $files = count(Storage::allFiles());

        $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile()], ['Accept' => 'application/json'])
            ->assertStatus(503)->assertJsonPath('message', trans('studio.template.word_soon'));
        $this->post(route('studio.templates.file', [$this->workspace, $id]), ['file' => studioWordFile()], ['Accept' => 'application/json'])
            ->assertStatus(503)->assertJsonPath('message', trans('studio.template.word_soon'));
        $this->postJson(route('studio.templates.test', [$this->workspace, $id]))->assertStatus(503)->assertJsonPath('message', trans('studio.template.word_soon'));
        $this->postJson(route('studio.generate', $this->workspace), ['template_id' => $id, 'messages' => [['role' => 'user', 'content' => 'טופס בקשה']]])
            ->assertStatus(503)->assertJsonPath('message', trans('studio.template.word_soon'));

        expect(StudioTemplate::forWorkspace($this->workspace)->where('kind', 'word')->count())->toBe(1)
            ->and(count(Storage::allFiles()))->toBe($files)
            ->and(trans('studio.template.word_soon', [], 'he'))->toBe('העלאת תבנית Word תהיה זמינה בקרוב.');

        // A quick template is the engine's own page: it still previews.
        $this->postJson(route('studio.templates.quick.preview', $this->workspace), ['org_name_he' => 'עיריית הדוגמה'])->assertOk()->assertJsonPath('pages.0.page', 1);
    });

    it('says so when the engine cannot be asked its version, never a 500', function () {
        StudioFakes::engine(['healthz' => fn () => Http::response(['error' => ['code' => 'busy']], 503)]);
        \Illuminate\Support\Facades\Cache::forget('studio:docs-engine-version');

        $this->post(route('studio.templates.word', $this->workspace), ['file' => studioWordFile()], ['Accept' => 'application/json'])
            ->assertStatus(503)->assertJsonPath('message', trans('studio.template.word_soon'));
    });
});

it('serves a JPG logo from a disk that cannot presign as a picture, shown where it is', function () {
    $jpg = "\xFF\xD8\xFF\xE0" . str_repeat('x', 64);
    $asset = $this->post(route('studio.templates.assets', $this->workspace), ['file' => UploadedFile::fake()->createWithContent('logo.jpg', $jpg)], ['Accept' => 'application/json'])
        ->assertCreated()->json();

    $served = $this->get($asset['url'])->assertOk();
    expect($served->headers->get('Content-Type'))->toBe('image/jpeg')
        ->and($served->headers->get('Content-Disposition'))->toBeNull()
        ->and($served->headers->get('X-Content-Type-Options'))->toBe('nosniff')
        ->and($served->streamedContent())->toBe($jpg);

    // Only PNG and JPG are shown in place: anything else (an SVG too) is downloaded, never sniffed.
    $storage = app(\App\Service\Studio\StudioStorage::class);
    $storage->put($svg = "studio/{$this->workspace->id}/templates/assets/drawing.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>');
    $downloaded = $this->get($storage->temporaryUrl($svg, null, 5)['url'])->assertOk();
    expect($downloaded->headers->get('Content-Type'))->toBe('application/octet-stream')
        ->and($downloaded->headers->get('Content-Disposition'))->toContain('attachment')
        ->and($downloaded->headers->get('X-Content-Type-Options'))->toBe('nosniff');

    // A JPG asked for by name is still a download; a link past its time, or altered, is refused.
    $this->get($storage->temporaryUrl("studio/{$this->workspace->id}/templates/assets/{$asset['asset_id']}.jpg", 'לוגו.jpg', 5)['url'])
        ->assertOk()->assertHeader('Content-Type', 'image/jpeg');
    expect($this->get($storage->temporaryUrl("studio/{$this->workspace->id}/templates/assets/{$asset['asset_id']}.jpg", 'לוגו.jpg', 5)['url'])->headers->get('Content-Disposition'))->toContain('attachment');
    $this->get($asset['url'] . 'x')->assertForbidden();
    $this->travel(2)->hours();
    $this->get($asset['url'])->assertForbidden();
});

describe('a template\'s files', function () {
    // Every upload shares one bucket in production: a path is only ever the server's, under the workspace's own studio/{id}/.
    beforeEach(function () {
        $this->foreign = 'forms/42/submissions/1337/render.pdf';
        $this->otherAsset = \App\Service\Studio\StudioTemplates::assetFile($this->workspace->id + 1, (string) Str::uuid(), 'png');
        Storage::put($this->foreign, '%PDF-1.7 another customer\'s submission');
        Storage::put($this->otherAsset, StudioFakes::png());
    });

    it('takes no file path from a request to the template API from before kinds, and keeps only text, switches and lines', function () {
        $created = $this->post(route('studio.templates.store', $this->workspace), [
            'name' => 'תבנית ישנה',
            'settings' => [
                'logo_path' => $this->foreign,
                'header_image_path' => $this->otherAsset,
                'footer_image_path' => [$this->foreign],
                'header_image_name' => 'x.pdf',
                'org_name' => 'הארגון',
                'administration_lines' => ['שורה ראשונה'],
                'description' => ['not' => 'text'],
                'scan_box' => true,
            ],
        ], ['Accept' => 'application/json'])->assertCreated()->json('template');

        expect($created['thumbnail_url'])->toBeNull()
            ->and(StudioTemplate::find($created['id'])->settings)->toBe(['org_name' => 'הארגון', 'administration_lines' => ['שורה ראשונה'], 'scan_box' => true]);
        $this->getJson(route('studio.templates.index', $this->workspace))->assertOk();
    });

    it('never links, reads or sends a file a stored template names outside its workspace, and still its own', function () {
        $template = StudioTemplate::query()->create([
            'workspace_id' => $this->workspace->id, 'name' => 'נשמרה קודם', 'kind' => StudioTemplate::KIND_QUICK,
            'settings' => ['logo_path' => $this->foreign, 'header_image_path' => $this->otherAsset, 'footer_image_path' => [$this->foreign]],
        ]);
        $assets = app(\App\Service\Studio\StudioAssets::class);

        $listed = collect($this->getJson(route('studio.templates.index', $this->workspace))->assertOk()->json('data'))->firstWhere('id', $template->id);
        $detail = $this->getJson(route('studio.templates.show', [$this->workspace, $template->id]))->assertOk()->json('template');
        expect($listed['thumbnail_url'])->toBeNull()
            ->and([$detail['quick']['logo_url'], $detail['quick']['logo_asset_id'], $detail['quick']['header_image_url'], $detail['quick']['footer_image_url']])->toBe([null, null, null, null])
            ->and($assets->forTemplate($template))->toBe([])
            ->and($assets->imagesForTemplate($template))->toBe([]);

        $own = \App\Service\Studio\StudioTemplates::assetFile($this->workspace->id, (string) Str::uuid(), 'png');
        Storage::put($own, StudioFakes::png());
        $template->forceFill(['settings' => ['logo_path' => $own, 'header_image_path' => $own]])->save();
        $template->refresh();
        expect($assets->forTemplate($template))->toHaveKey(\App\Service\Studio\StudioAssets::NEW_LOGO)
            ->and($assets->imagesForTemplate($template))->toHaveKey(\App\Service\Studio\StudioAssets::HEADER_IMAGE)
            ->and($this->getJson(route('studio.templates.show', [$this->workspace, $template->id]))->json('template.quick.logo_url'))->toBeString();
    });

    it('keeps the template API from before kinds within the workspace\'s templates', function () {
        foreach (range(1, \App\Service\Studio\StudioTemplates::MAX_TEMPLATES) as $index) {
            StudioTemplate::query()->create(['workspace_id' => $this->workspace->id, 'name' => "תבנית {$index}", 'settings' => []]);
        }

        $this->post(route('studio.templates.store', $this->workspace), ['name' => 'אחת יותר מדי'], ['Accept' => 'application/json'])
            ->assertStatus(422)
            ->assertJsonPath('errors.template.0', trans('studio.template.too_many', ['count' => \App\Service\Studio\StudioTemplates::MAX_TEMPLATES]));
    });
});
