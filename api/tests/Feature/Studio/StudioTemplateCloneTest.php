<?php

use App\Models\Studio\StudioTemplate;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;

/**
 * B-Q01: a Word template copied into another workspace (studio:clone-library,
 * the organisation setup) is the same template there: its files copied into
 * that workspace's own folder, its pages shown, its sample drawn and a form
 * generated in it exactly as in the workspace it came from.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    $this->generated = [];
    StudioFakes::engine([
        'healthz' => ['status' => 'ok', 'engine_version' => '0.5.3.12'],
        'template/analyze' => fn () => [
            'engine_version' => '0.5.3.12', 'format' => 'docx', 'page_count' => 1, 'page_size' => 'A4',
            'page' => ['width_pt' => 595.3, 'height_pt' => 841.9],
            'pages' => [['page' => 1, 'width' => 909, 'height' => 1286, 'png_b64' => base64_encode(StudioFakes::png())]],
            'parts' => [
                ['id' => 'hdr', 'kind' => 'header', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.03, 'w' => 0.8, 'h' => 0.1]],
                ['id' => 'b1', 'kind' => 'fixed_text', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.15, 'w' => 0.8, 'h' => 0.02]],
                ['id' => 'b2', 'kind' => 'signatures', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.8, 'w' => 0.8, 'h' => 0.08]],
            ],
            'insert_points' => [['id' => 'b2:before', 'kind' => 'paragraph', 'page' => 1, 'box' => ['x' => 0.1, 'y' => 0.8, 'w' => 0.8, 'h' => 0.006]]],
            'suggested_insert_at' => 'b2:before',
            'suggested_region' => ['page' => 1, 'box' => ['x' => 0.1, 'y' => 0.2, 'w' => 0.8, 'h' => 0.5]],
            'has_declaration' => false, 'has_signatures' => true,
            'warnings' => [],
        ],
        'generate' => function (Request $request) {
            $this->generated[] = $request->data();

            return [
                'engine_version' => '0.5.3.12',
                'docx_b64' => base64_encode(DocumentFixtures::docx('טופס לדוגמה')),
                'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)),
                'page_count' => 1,
                'previews' => [['page' => 1, 'width' => 662, 'height' => 935, 'png_b64' => base64_encode(StudioFakes::png())]],
                'warnings' => [],
            ];
        },
    ]);
    Cache::forget('studio:docs-engine-version');
    [$this->user, $this->source] = StudioFakes::actingMember();
    $this->targetUser = $this->createUser();
    $this->target = $this->createUserWorkspace($this->targetUser);
});

it('copies a Word template into the other workspace\'s own folder, and it shows, previews and generates there exactly as it did', function () {
    $id = $this->post(route('studio.templates.word', $this->source), [
        'file' => UploadedFile::fake()->createWithContent('נייר מכתבים.docx', DocumentFixtures::docx('המוסד לביטוח לאומי', 'מכתב')),
    ], ['Accept' => 'application/json'])->assertStatus(202)->json('template.id');
    // What a person decided about it: a part, and the place a form goes.
    $this->patchJson(route('studio.templates.update', [$this->source, $id]), ['parts' => [['id' => 'b1', 'kind' => 'declaration']]])->assertOk();
    $source = StudioTemplate::findOrFail($id);
    $shown = fn (string $workspace, string $template) => $this->getJson(route('studio.templates.show', [$workspace, $template]))->assertOk()->json('template');
    $sample = function (string $workspace, string $template): array {
        $this->postJson(route('studio.templates.test', [$workspace, $template]))->assertOk();

        return end($this->generated);
    };
    $before = $shown($this->source->id, $id);
    $sentBefore = $sample($this->source->id, $id);

    // Its studio opened, as only an explicit OK does (--enable-access, audited).
    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--enable-access' => true])->assertSuccessful();

    $copy = StudioTemplate::query()->where('workspace_id', $this->target->id)->sole();
    $own = "studio/{$this->target->id}/templates/{$copy->id}/copied/";
    $paths = [$copy->source_path, $copy->base_docx_path, $copy->thumbnail_path, ...array_column((array) $copy->analysis['pages'], 'path')];
    expect($paths)->each->toStartWith($own)
        // The same bytes as the files they were copied from.
        ->and(Storage::get($copy->base_docx_path))->toBe(Storage::get($source->base_docx_path))
        ->and(Storage::get($copy->source_path))->toBe(Storage::get($source->source_path))
        ->and(Storage::get($copy->thumbnail_path))->toBe(Storage::get($source->thumbnail_path))
        // What was read and decided comes with it.
        ->and($copy->only(['kind', 'status', 'source_format', 'content_region']))->toBe($source->fresh()->only(['kind', 'status', 'source_format', 'content_region']))
        ->and(array_diff_key((array) $copy->analysis, ['pages' => true]))->toBe(array_diff_key((array) $source->fresh()->analysis, ['pages' => true]));

    $this->actingAs($this->targetUser);
    $after = $shown($this->target->id, $copy->id);
    $sentAfter = $sample($this->target->id, $copy->id);
    $without = fn (array $template) => array_diff_key($template, array_flip(['id', 'created_at', 'updated_at', 'thumbnail_url', 'pages', 'created_by']));

    // Shown the same, its page from its own folder, bytes for bytes.
    expect($without($after))->toBe($without($before))
        ->and(count($after['pages']))->toBe(count($before['pages']))
        ->and($this->get($after['pages'][0]['url'])->assertOk()->streamedContent())->toBe($this->get($before['pages'][0]['url'])->assertOk()->streamedContent())
        // Drawn the same: the same file, the same corrections, the same form.
        ->and($sentAfter)->toEqual($sentBefore)
        ->and($sentAfter['template_b64'])->toBe($sentBefore['template_b64'])
        ->and($sentAfter['roles'])->toBe(['b1' => 'declaration']);
});

it('keeps the name of a file that is not there, as before, and never copies the workspace\'s own again', function () {
    $template = StudioTemplate::query()->create([
        'workspace_id' => $this->source->id, 'name' => 'תבנית', 'kind' => StudioTemplate::KIND_WORD, 'status' => StudioTemplate::STATUS_READY,
        'source_path' => "studio/{$this->source->id}/templates/x/source.docx", 'source_format' => 'docx',
        'base_docx_path' => "studio/{$this->source->id}/templates/x/template.docx", 'settings' => [],
    ]);
    Storage::put($template->source_path, 'docx bytes');

    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id])->assertSuccessful();

    $copy = StudioTemplate::query()->where('workspace_id', $this->target->id)->sole();
    expect($copy->source_path)->toStartWith("studio/{$this->target->id}/templates/{$copy->id}/copied/")
        ->and(Storage::get($copy->source_path))->toBe('docx bytes')
        // Not there to copy: named as it was.
        ->and($copy->base_docx_path)->toBe($template->base_docx_path);
});

/*
 * The API review (October 23): the copy walked every string of the reading,
 * a part's `excerpt` (the template's own text) too, and copied any studio
 * key it found, of any workspace, into the copy's folder. A template that
 * quoted another workspace's key got that file at the next clone or setup.
 */
it('copies only the files a template names that are its own workspace\'s, never a key its text quotes', function () {
    $other = $this->createUserWorkspace($this->createUser());
    $foreign = "studio/{$other->id}/" . \Illuminate\Support\Str::uuid() . '/v1/secret.pdf';
    $quotedOwn = "studio/{$this->source->id}/" . \Illuminate\Support\Str::uuid() . '/v1/own.pdf';
    Storage::put($foreign, '%PDF-1.7 another workspace\'s');
    Storage::put($quotedOwn, '%PDF-1.7 a form of its own');
    $template = StudioTemplate::query()->create([
        'workspace_id' => $this->source->id, 'name' => 'תבנית', 'kind' => StudioTemplate::KIND_WORD, 'status' => StudioTemplate::STATUS_READY,
        'source_path' => "studio/{$this->source->id}/templates/x/source.docx", 'source_format' => 'docx',
        'base_docx_path' => "studio/{$this->source->id}/templates/x/template.docx", 'settings' => [],
        'thumbnail_path' => "studio/{$this->source->id}/templates/x/page-1.png",
        'analysis' => [
            'pages' => [['page' => 1, 'path' => "studio/{$this->source->id}/templates/x/page-1.png"], ['page' => 2, 'path' => $foreign]],
            'parts' => [['id' => 'b1', 'kind' => 'fixed_text', 'page' => 1, 'excerpt' => "ראו {$foreign} וגם {$quotedOwn}"], ['id' => 'b2', 'kind' => 'fixed_text', 'page' => 1, 'excerpt' => $foreign]],
        ],
    ]);
    foreach ([$template->source_path, $template->base_docx_path, $template->thumbnail_path] as $path) {
        Storage::put($path, 'bytes of ' . basename($path));
    }

    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id])->assertSuccessful();

    $copy = StudioTemplate::query()->where('workspace_id', $this->target->id)->sole();
    $own = "studio/{$this->target->id}/templates/{$copy->id}/copied/";
    expect([$copy->source_path, $copy->base_docx_path, $copy->thumbnail_path, $copy->analysis['pages'][0]['path']])->each->toStartWith($own)
        // Its text stays its text; another workspace's page is named, never copied.
        ->and($copy->analysis['parts'][0]['excerpt'])->toBe("ראו {$foreign} וגם {$quotedOwn}")
        ->and($copy->analysis['parts'][1]['excerpt'])->toBe($foreign)
        ->and($copy->analysis['pages'][1]['path'])->toBe($foreign)
        ->and(collect(Storage::allFiles("studio/{$this->target->id}"))->filter(fn (string $file) => str_ends_with($file, 'secret.pdf') || str_ends_with($file, 'own.pdf'))->values()->all())->toBe([]);
});
