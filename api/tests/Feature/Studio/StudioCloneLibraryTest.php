<?php

use App\Models\Studio\StudioCheck;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Models\Studio\StudioTemplate;
use App\Service\Studio\StudioAccess;
use App\Service\Studio\StudioVersioning;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;

/**
 * A demo starts from a fresh copy of the library: each form as it was
 * uploaded, over the same files, with what the map, checks and chat read
 * from it, and none of the rehearsal in it.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    $bilingual = 'טופס תביעה לדמי אבטלה. לשאלות: 04-8812345. ' . str_repeat('ﻃﻠﺐ ﺩﻓﻊ ﺃﺟﺮﺓ ', 6);
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect(str_starts_with((string) $request['filename'], 'b')
        ? ['text' => $bilingual, 'text_excerpt' => $bilingual]
        : ['text' => 'המוסד לביטוח לאומי. טופס בקשה.', 'text_excerpt' => 'המוסד לביטוח לאומי. טופס בקשה.'])]);

    [$this->user, $this->source] = StudioFakes::actingMember();
    // The demo's own workspace, not yet given the studio.
    $this->target = $this->createUserWorkspace($this->createUser());

    $upload = fn (string $name, string $path, int $pages) => StudioDocument::find($this->post(route('studio.documents.store', $this->source), [
        'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf($pages))],
        'paths' => [$path],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id'));

    $this->a = $upload('a.pdf', 'טפסים/כללי/a.pdf', 1);
    $this->b = $upload('b.pdf', 'טפסים/אבטלה/b.pdf', 2);

    // A rehearsal left "a" at a second version.
    $this->v1 = $this->a->currentVersion;
    $v2 = app(StudioVersioning::class)->createVersion($this->a, $this->v1, '%PDF-1.7 renamed', 'pdf');
    StudioDocumentVersion::query()->whereKey($v2->id)->update(['meta' => json_encode($this->v1->meta), 'text_excerpt' => 'הביטוח הלאומי. טופס בקשה.']);
    app(StudioVersioning::class)->makeCurrent($this->a->fresh(), $v2->fresh());

    StudioTemplate::query()->create(['workspace_id' => $this->source->id, 'name' => 'ברירת מחדל – ביטוח לאומי', 'settings' => ['logo' => 'btl'], 'is_default' => true]);
    $this->postJson(route('studio.checks.store', $this->source), ['kind' => 'phrase_present', 'params' => ['phrase' => 'דואר רשום', 'morphology' => 'he_prefixes'], 'label_he' => 'דואר רשום'])->assertCreated();
});

it('copies a Word template whole: its kind, its reading, its region and its picture, never with its source\'s workspace in it', function () {
    $word = StudioTemplate::query()->create([
        'workspace_id' => $this->source->id, 'name' => 'תבנית Word', 'kind' => StudioTemplate::KIND_WORD, 'status' => StudioTemplate::STATUS_READY,
        'source_path' => "studio/{$this->source->id}/templates/x/source.docx", 'source_format' => 'docx',
        'base_docx_path' => "studio/{$this->source->id}/templates/x/template.docx", 'thumbnail_path' => "studio/{$this->source->id}/templates/x/thumbnail.png",
        'analysis' => ['parts' => [['id' => 'b1', 'kind' => 'header', 'page' => 1, 'box' => ['x' => 0, 'y' => 0, 'w' => 1, 'h' => 0.1]]], 'person_kinds' => ['b1' => 'header']],
        'content_region' => ['page' => 1, 'box' => ['x' => 0.1, 'y' => 0.2, 'w' => 0.8, 'h' => 0.6]],
        'settings' => [],
    ]);

    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--originals-only' => true])->assertSuccessful();

    $copy = StudioTemplate::query()->where('workspace_id', $this->target->id)->where('name', 'תבנית Word')->sole();
    expect($copy->only(['kind', 'status', 'source_path', 'source_format', 'base_docx_path', 'thumbnail_path', 'analysis', 'content_region', 'is_default']))
        ->toBe($word->fresh()->only(['kind', 'status', 'source_path', 'source_format', 'base_docx_path', 'thumbnail_path', 'analysis', 'content_region', 'is_default']))
        ->and($copy->isWord())->toBeTrue();
});

it('says what it would copy and copies nothing on a dry run', function () {
    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--originals-only' => true, '--dry-run' => true])
        ->expectsOutputToContain('Would copy 2 document(s) (as uploaded), 1 template(s), 0 pinned check(s)')
        ->assertSuccessful();

    expect(StudioDocument::forWorkspace($this->target)->count())->toBe(0);
});

it('copies each form as uploaded over the same files, with its templates, never opens the target\'s studio, and does it once', function () {
    config(['app.front_url' => 'https://app.formy.test']);
    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--originals-only' => true])
        ->expectsOutputToContain("Workspace {$this->target->id} ({$this->target->name}): https://app.formy.test/studio?workspace_id={$this->target->id}")
        ->expectsOutputToContain("The studio stays closed for workspace {$this->target->id}. To open it, with an explicit OK: php artisan studio:access {$this->target->id} --enable")
        ->assertSuccessful();

    $copies = StudioDocument::forWorkspace($this->target)->with('versions', 'currentVersion')->get()->keyBy('original_filename');
    $a = $copies['a.pdf'];
    $b = $copies['b.pdf'];

    expect($copies)->toHaveCount(2)
        ->and($a->versions)->toHaveCount(1)
        ->and($a->currentVersion->storage_path)->toBe($this->v1->storage_path)
        ->and($a->currentVersion->sha256)->toBe($this->v1->sha256)
        ->and($a->currentVersion->text_excerpt)->toBe('המוסד לביטוח לאומי. טופס בקשה.')
        ->and($a->old_name_count)->toBe($this->v1->meta['health']['old_name']['total'] ?? 0)
        ->and($a->folder)->toBe('טפסים/כללי')
        ->and($b->language)->toBe('mixed')
        ->and($b->currentVersion->thumbnail_path)->toBe(StudioDocument::find($this->b->id)->currentVersion->thumbnail_path)
        ->and(StudioTemplate::query()->where('workspace_id', $this->target->id)->pluck('name')->all())->toBe(['ברירת מחדל – ביטוח לאומי'])
        ->and(StudioCheck::forWorkspace($this->target->id)->where('is_default', false)->count())->toBe(0)
        // No account gets the studio without an explicit OK: a copy never opens it.
        ->and(app(StudioAccess::class)->workspaceEnabled($this->target))->toBeFalse();

    // The source is as it was: "a" still at its second version.
    expect(StudioDocument::find($this->a->id)->currentVersion->number)->toBe(2);

    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--originals-only' => true])
        ->expectsOutputToContain('already has 2 studio document(s)')
        ->assertFailed();
    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--originals-only' => true, '--force' => true, '--with-checks' => true])
        ->expectsOutputToContain('Copying 0 document(s) (as uploaded), 0 template(s), 1 pinned check(s)')
        ->assertSuccessful();
    expect(StudioDocument::forWorkspace($this->target)->count())->toBe(2)
        ->and(StudioCheck::forWorkspace($this->target->id)->where('label_he', 'דואר רשום')->exists())->toBeTrue();
});

/*
 * B's check (October 23): the copy opened the studio for its target, with no
 * audit row - how 418 and 465 came to have it. It now opens it only when
 * asked (--enable-access), audited as studio:access --enable is.
 */
it('opens the target\'s studio only when asked, audited as studio:access is', function () {
    // The workspace audit, as production keeps it (off in the test suite).
    config(['audit.enabled' => true, 'audit.categories.workspace' => true]);
    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--originals-only' => true, '--enable-access' => true, '--dry-run' => true])
        ->expectsOutputToContain("Would open the studio for workspace {$this->target->id}, audited.")
        ->assertSuccessful();
    expect(app(StudioAccess::class)->workspaceEnabled($this->target))->toBeFalse();

    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--originals-only' => true, '--enable-access' => true])
        ->expectsOutputToContain("Opened the studio for workspace {$this->target->id}.")
        ->assertSuccessful();

    $audit = \App\Models\AdminAuditLog::query()->where('action', 'workspace.studio_access_enabled')->sole();
    expect(app(StudioAccess::class)->workspaceEnabled($this->target))->toBeTrue()
        ->and($audit->workspace_id)->toBe($this->target->id)
        ->and($audit->summary)->toBe('Document Studio opened (console)')
        ->and($audit->meta['note'])->toBe("studio:clone-library from workspace {$this->source->id}")
        ->and(\App\Models\Studio\StudioWorkspaceAccess::query()->find($this->target->id)->note)->toBe("studio:clone-library from workspace {$this->source->id}");
});

/*
 * Z2 (the enterprise QA, October 23): the copy took a template's settings as
 * they were, so its pictures kept the source's folder, and the gate that
 * shows only a workspace's own files hid them: the copy showed and drew
 * without its logo, header and footer. Its pictures are the target's own
 * assets now, a logo from the template API before kinds too (Z1); and the
 * studio profile comes when asked.
 */
it('makes a template\'s pictures the target\'s own, and gives it the source\'s profile when asked', function () {
    StudioTemplate::query()->delete();
    $storage = app(\App\Service\Studio\StudioStorage::class);
    $asset = fn (string $ext) => \App\Service\Studio\StudioTemplates::assetFile($this->source->id, (string) \Illuminate\Support\Str::uuid(), $ext);
    $template = StudioTemplate::query()->create(['workspace_id' => $this->source->id, 'name' => 'תבנית מהירה', 'kind' => StudioTemplate::KIND_QUICK, 'status' => StudioTemplate::STATUS_READY, 'settings' => [], 'is_default' => true]);
    $settings = [
        'header_image_path' => $asset('png'),
        'footer_image_path' => $asset('jpg'),
        // A logo from the template API before kinds, in the template's own folder.
        'logo_path' => $storage->templatePath($this->source->id, $template->id, 'logo.png'),
        'org_name' => 'המוסד לביטוח לאומי',
    ];
    foreach (['header_image_path', 'footer_image_path', 'logo_path'] as $key) {
        $storage->put($settings[$key], 'bytes of ' . $key);
    }
    $template->forceFill(['settings' => $settings])->save();
    StudioFakes::btlProfile($this->source);

    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--originals-only' => true, '--with-profile' => true])->assertSuccessful();

    $copy = StudioTemplate::query()->where('workspace_id', $this->target->id)->sole();
    foreach (['header_image_path', 'footer_image_path', 'logo_path'] as $key) {
        expect($copy->settings[$key])->toStartWith("studio/{$this->target->id}/templates/assets/")
            ->and($copy->ownFile($key))->toBe($copy->settings[$key])
            ->and($storage->get($copy->settings[$key]))->toBe('bytes of ' . $key);
    }
    $profiles = app(\App\Service\Studio\StudioProfile::class);
    expect($copy->settings['org_name'])->toBe('המוסד לביטוח לאומי')
        ->and($profiles->equivalents($this->target))->toBe($profiles->equivalents($this->source))
        ->and($profiles->equivalents($this->target))->not->toBe([]);
});

it('copies only the source\'s default template, still the default, or the templates named, or none', function () {
    StudioTemplate::query()->create(['workspace_id' => $this->source->id, 'name' => 'הצעת מחיר', 'settings' => [], 'is_default' => false]);
    $other = StudioTemplate::query()->create(['workspace_id' => $this->source->id, 'name' => 'תבנית נוספת', 'settings' => [], 'is_default' => false]);
    $names = fn ($workspace) => StudioTemplate::query()->where('workspace_id', $workspace->id)->orderBy('name')->pluck('is_default', 'name')->map(fn ($default) => (bool) $default)->all();

    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--templates' => 'default'])
        ->expectsOutputToContain('1 template(s)')
        ->assertSuccessful();
    expect($names($this->target))->toBe(['ברירת מחדל – ביטוח לאומי' => true])
        // Nothing in the target's own audit names a template it never had.
        ->and(\App\Models\AdminAuditLog::query()->where('workspace_id', $this->target->id)->where('action', 'studio.template.deleted')->exists())->toBeFalse();

    $named = $this->createUserWorkspace($this->createUser());
    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $named->id, '--template' => [$other->id]])->assertSuccessful();
    expect($names($named))->toBe(['תבנית נוספת' => false]);

    $none = $this->createUserWorkspace($this->createUser());
    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $none->id, '--templates' => 'none'])->assertSuccessful();
    expect($names($none))->toBe([])
        ->and(StudioDocument::forWorkspace($none)->count())->toBe(2);
});

it('refuses template options it cannot meet, and copies nothing', function () {
    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--templates' => 'some'])
        ->expectsOutputToContain('--templates is one of all, default or none')
        ->assertFailed();
    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--templates' => 'default', '--template' => ['x']])
        ->expectsOutputToContain('Choose one of --templates and --template.')
        ->assertFailed();
    $this->artisan('studio:clone-library', ['source' => $this->source->id, 'target' => $this->target->id, '--template' => ['00000000-0000-0000-0000-000000000000']])
        ->expectsOutputToContain("Workspace {$this->source->id} has no template 00000000-0000-0000-0000-000000000000.")
        ->assertFailed();

    expect(StudioDocument::forWorkspace($this->target)->count())->toBe(0)
        ->and(StudioTemplate::query()->where('workspace_id', $this->target->id)->count())->toBe(0);
});
