<?php

use App\Http\Resources\FormResource;
use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Template;
use App\Service\Forms\TemplateSourceAttribution;
use Illuminate\Support\Facades\DB;
use Tests\Support\TemplateContentFixture;

beforeEach(function () {
    config(['audit.enabled' => true, 'audit.categories.form' => true, 'audit.sample_rates.form' => 1]);
    $this->sourceUser = $this->actingAsUser();
    $this->sourceWorkspace = $this->createUserWorkspace($this->sourceUser);
});

function saveTemplateSourceForm($test, ?array $source = null): Form
{
    $data = (new FormResource($test->makeForm($test->sourceUser, $test->sourceWorkspace, [
        'visibility' => 'draft', 'properties' => [],
    ])))->toArray(request());
    if ($source !== null) {
        $data['template_source'] = $source;
    }
    $response = $test->postJson(route('open.forms.store'), $data)->assertSuccessful();
    expect($response->json('form'))->not->toHaveKey('template_source');

    return Form::findOrFail($response->json('form.id'));
}

function templateSourceLog(Form $form): ?array
{
    return AdminAuditLog::where('action', 'form.created')->where('target_id', (string) $form->id)
        ->first()?->meta['template_source'] ?? null;
}

it('records only a resolved public source in audit metadata, not the form or duplicate', function () {
    $template = Template::create([
        'creator_id' => $this->sourceUser->id, 'name' => 'Public source fixture',
        'description' => 'Fixture', 'short_description' => 'Fixture',
        'publicly_listed' => true, 'structure' => ['properties' => []],
    ]);
    $form = saveTemplateSourceForm($this, [
        'contract' => 'template-origin-v1', 'slug' => $template->slug, 'ref' => 'compare_jotform',
    ]);
    expect(templateSourceLog($form))->toBe([
        'contract' => 'template-origin-v1', 'status' => 'public_template',
        'slug' => $template->slug, 'ref' => 'compare_jotform',
    ]);
    expect($form->getAttributes())->not->toHaveKey('template_source');
    expect($form->toArray())->not->toHaveKey('template_source');
    $updated = (new FormResource($form))->toArray(request());
    $updated['template_source'] = ['contract' => 'template-origin-v1', 'slug' => 'not-a-real-template'];
    $this->putJson(route('open.forms.update', $form), $updated, ['If-Match' => $updated['etag']])->assertSuccessful()
        ->assertJsonMissingPath('form.template_source');
    expect(templateSourceLog($form)['slug'])->toBe($template->slug);
    $form->refresh();
    $response = $this->postJson(route('open.forms.duplicate', $form->id), [
        'expected_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $copy = Form::findOrFail($response->json('new_form.id'));
    expect(templateSourceLog($copy))->toBeNull();
});

it('does not reject author work or retain missing and private identifiers', function () {
    foreach (['not-a-real-template', '../private-form'] as $slug) {
        $form = saveTemplateSourceForm($this, ['contract' => 'template-origin-v1', 'slug' => $slug, 'ref' => 'private-person']);
        expect(templateSourceLog($form))->toBe(['contract' => 'template-origin-v1', 'status' => 'unavailable']);
    }
});

it('records the exact signature tool ref only for a resolved public customer template', function () {
    $slug = 'work-completion-confirmation-form-template';
    $source = ['contract' => 'template-origin-v1', 'slug' => $slug, 'ref' => 'tools_signature_maker'];
    $form = saveTemplateSourceForm($this, $source);
    expect(templateSourceLog($form))->toBe([
        'contract' => 'template-origin-v1', 'status' => 'public_template',
        'slug' => $slug, 'ref' => 'tools_signature_maker',
    ]);

    $unknownRef = saveTemplateSourceForm($this, [...$source, 'ref' => 'tools_signature_maker_private']);
    expect(templateSourceLog($unknownRef))->not->toHaveKey('ref');

    // A row of its own to make private: an owned template's file outranks its row.
    $hidden = Template::create([
        'slug' => 'private-signature-fixture-template',
        'name' => 'Private fixture',
        'short_description' => 'Private fixture',
        'description' => 'Private fixture',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => false,
    ]);
    $private = saveTemplateSourceForm($this, [...$source, 'slug' => $hidden->slug]);
    expect(templateSourceLog($private))->toBe([
        'contract' => 'template-origin-v1', 'status' => 'unavailable',
    ]);
});

it('records the in-app ref the creation screen offers, like the client does', function (string $ref) {
    $slug = 'work-completion-confirmation-form-template';
    $form = saveTemplateSourceForm($this, ['contract' => 'template-origin-v1', 'slug' => $slug, 'ref' => $ref]);

    expect(templateSourceLog($form))->toBe([
        'contract' => 'template-origin-v1', 'status' => 'public_template',
        'slug' => $slug, 'ref' => $ref,
    ]);
})->with(['forms_create_intent', 'dashboard_search']);

it('keeps the server and client template refs in step', function () {
    $client = file_get_contents(base_path('../client/lib/auth/template-intent.js'));
    preg_match('/TEMPLATE_REFS = new Set\(\[(.*?)\]\)/s', $client, $match);
    preg_match_all("/'([^']+)'/", $match[1] ?? '', $refs);

    expect(collect($refs[1])->sort()->values()->all())
        ->toBe(collect(TemplateSourceAttribution::REFS)->sort()->values()->all());

    preg_match('/HOME_TEMPLATE_REF_PATTERN = (\/.*\/)\n/', $client, $pattern);
    expect($pattern[1] ?? null)->toBe(substr(TemplateSourceAttribution::HOME_REF_PATTERN, 0, -1));
});

it('records the per-template homepage refs by shape and nothing that only resembles them', function () {
    $slug = 'work-completion-confirmation-form-template';
    foreach (['home_start_work_completion_confirmation_form_template', 'home_templates_work_completion_confirmation_form_template'] as $ref) {
        $form = saveTemplateSourceForm($this, ['contract' => 'template-origin-v1', 'slug' => $slug, 'ref' => $ref]);
        expect(templateSourceLog($form))->toBe([
            'contract' => 'template-origin-v1', 'status' => 'public_template', 'slug' => $slug, 'ref' => $ref,
        ]);
    }

    foreach (['home_start_', 'home_start_Work', 'home_start_work-log', 'home_other_work_log', 'home_start_work__log', 'home_start_work_log_'] as $ref) {
        expect(TemplateSourceAttribution::validRef($ref))->toBeFalse();
    }
    expect(TemplateSourceAttribution::validRef('home_templates_' . str_repeat('a', 82)))->toBeFalse()
        ->and(TemplateSourceAttribution::validRef('home_templates_' . str_repeat('a', 81)))->toBeTrue()
        ->and(TemplateSourceAttribution::validRef(['home_start_work_log']))->toBeFalse()
        ->and(TemplateSourceAttribution::validRef('compare_tofsy'))->toBeTrue();
});

it('separates explicit non-template creation from legacy and disabled audit unknowns', function () {
    expect(templateSourceLog(saveTemplateSourceForm($this)))->toBeNull();
    expect(templateSourceLog(saveTemplateSourceForm($this, ['contract' => 'template-origin-v1'])))
        ->toBe(['contract' => 'template-origin-v1', 'status' => 'not_selected']);
    config(['audit.categories.form' => false]);
    expect(templateSourceLog(saveTemplateSourceForm($this, ['contract' => 'template-origin-v1'])))->toBeNull();
});

it('lets a current private database row veto checked-in catalog fallback', function () {
    $content = TemplateContentFixture::bind()->local([
        'slug' => 'formy-vetoed-local', 'name' => 'תבנית מקומית', 'publicly_listed' => true,
        'structure' => ['properties' => []],
    ]);

    try {
        $sources = app(TemplateSourceAttribution::class);
        expect($sources->isPublic('formy-vetoed-local'))->toBeTrue()
            ->and($sources->isPublic('formy-vetoed-local', allowCatalog: false))->toBeFalse();

        DB::table('templates')->insert([
            'slug' => 'formy-vetoed-local', 'name' => 'Private row', 'description' => '',
            'structure' => json_encode(['properties' => []]), 'publicly_listed' => false,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        expect($sources->isPublic('formy-vetoed-local'))->toBeFalse();
    } finally {
        $content->delete();
    }
});

it('excludes staff from source evidence without suppressing the security audit', function () {
    config(['opnform.template_editor_emails' => [$this->sourceUser->email]]);
    $form = saveTemplateSourceForm($this, ['contract' => 'template-origin-v1']);
    expect(templateSourceLog($form))->toBeNull();
    expect(AdminAuditLog::where('action', 'form.created')->where('target_id', (string) $form->id)->exists())->toBeTrue();
});
