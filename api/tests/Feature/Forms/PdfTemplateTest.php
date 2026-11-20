<?php

use App\Models\Forms\Form;
use App\Models\Forms\PdfTemplate;
use App\Service\Forms\PdfTemplateComposer;

it('creates, lists, updates and deletes a pdf template', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);
    $fieldId = collect($form->properties)->firstWhere('type', 'text')['id'];

    $created = $this->postJson(route('open.workspaces.form.pdf-templates.store', [$workspace, $form]), [
        'expected_revision' => $form->definition_revision,
        'name' => 'חוזה',
        'zones' => [['field_id' => $fieldId, 'page' => 1, 'x' => 20, 'y' => 30, 'width' => 60, 'font_size' => 12]],
    ])->assertSuccessful()->json();

    expect($created['name'])->toBe('חוזה');

    $this->getJson(route('open.workspaces.form.pdf-templates', [$workspace, $form]))
        ->assertSuccessful()->assertJsonCount(1);

    $updated = $this->putJson(route('open.workspaces.form.pdf-templates.update', [$workspace, $form, $created['id']]), [
        'expected_revision' => $created['definition_revision'],
        'name' => 'חוזה מעודכן', 'zones' => [],
    ])->assertSuccessful()->assertJsonPath('name', 'חוזה מעודכן');

    $this->deleteJson(route('open.workspaces.form.pdf-templates.destroy', [$workspace, $form, $created['id']]), [
        'expected_revision' => $updated->json('definition_revision'),
    ])
        ->assertSuccessful();
    expect(PdfTemplate::count())->toBe(0);
    expect($form->fresh()->definition_revision)->toBe(4);
});

it('blocks free workspaces from pdf templates', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->getJson(route('open.workspaces.form.pdf-templates', [$workspace, $form]))->assertForbidden();
});

it('composes RTL html stamping the answer at its zone', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);
    $fieldId = collect($form->properties)->firstWhere('type', 'text')['id'];

    $template = $form->pdfTemplates()->create([
        'name' => 't', 'zones' => [['field_id' => $fieldId, 'page' => 1, 'x' => 10, 'y' => 10, 'width' => 50, 'font_size' => 12]],
    ]);
    $submission = $form->submissions()->create(['data' => [$fieldId => 'דוד כהן']]);

    $html = app(PdfTemplateComposer::class)->renderHtml($template, $form, $submission);

    expect($html)->toContain('dir="rtl"')->toContain('דוד כהן');
});

it('carries pdf templates onto a duplicated form', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);
    $fieldId = collect($form->properties)->firstWhere('type', 'text')['id'];

    $zones = [['field_id' => $fieldId, 'page' => 1, 'x' => 20, 'y' => 30, 'width' => 60, 'font_size' => 12]];
    $form->pdfTemplates()->create(['name' => 'חוזה', 'page_size' => 'Letter', 'zones' => $zones]);
    $form->pdfTemplates()->create(['name' => 'קבלה', 'zones' => []]);

    $newFormId = $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->json('new_form.id');

    $copies = PdfTemplate::where('form_id', $newFormId)->get()->keyBy('name');

    expect($copies)->toHaveCount(2)
        ->and($copies['חוזה']->page_size)->toBe('Letter')
        ->and($copies['חוזה']->zones)->toBe($zones)
        ->and($copies['קבלה']->zones)->toBe([]);

    // The layout is only meaningful if its zones still address real fields.
    // replicate() carries `properties` over verbatim, so the ids match.
    $copyFieldIds = collect(Form::find($newFormId)->properties)->pluck('id');
    expect($copyFieldIds)->toContain($fieldId);

    // Copied, not reparented — the source form keeps its own rows.
    expect(PdfTemplate::where('form_id', $form->id)->count())->toBe(2);
});

it('rejects a zone mapped to a field the form does not have', function () {
    // A stale mapping renders as an empty box: the PDF looks fine and quietly
    // lost an answer. Save time is the only moment the owner can still connect
    // the mistake to what they just did.
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);

    $this->postJson(route('open.workspaces.form.pdf-templates.store', [$workspace, $form]), [
        'expected_revision' => $form->definition_revision,
        'name' => 'חוזה',
        'zones' => [['field_id' => 'deleted_field', 'page' => 1, 'x' => 20, 'y' => 30]],
    ])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['zones.0.field_id']);
});

it('names the failing zone rather than rejecting the whole layout anonymously', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);
    $fieldId = collect($form->properties)->firstWhere('type', 'text')['id'];

    $this->postJson(route('open.workspaces.form.pdf-templates.store', [$workspace, $form]), [
        'expected_revision' => $form->definition_revision,
        'name' => 'חוזה',
        'zones' => [
            ['field_id' => $fieldId, 'page' => 1, 'x' => 10, 'y' => 10],
            ['field_id' => 'gone', 'page' => 1, 'x' => 20, 'y' => 30],
        ],
    ])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['zones.1.field_id'])
        ->assertJsonMissingValidationErrors(['zones.0.field_id']);
});

it('rejects a stale zone on update too, not only on create', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);
    $template = $form->pdfTemplates()->create(['name' => 'חוזה', 'zones' => []]);

    $this->putJson(route('open.workspaces.form.pdf-templates.update', [$workspace, $form, $template]), [
        'expected_revision' => $form->definition_revision,
        'name' => 'חוזה',
        'zones' => [['field_id' => 'gone', 'page' => 1, 'x' => 1, 'y' => 1]],
    ])->assertStatus(422);
});

it('renders the rest of the document when one stored zone is malformed', function () {
    // Rendering runs in a queued job, so a fatal here is not an error the
    // owner sees -- it is a PDF that never arrives.
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);
    $fieldId = collect($form->properties)->firstWhere('type', 'text')['id'];

    $template = new PdfTemplate(['name' => 'חוזה', 'zones' => [
        ['page' => 1, 'x' => 5, 'y' => 5],
        'not-an-array',
        ['field_id' => $fieldId, 'page' => 1, 'x' => 20, 'y' => 30],
    ]]);

    $submission = new \App\Models\Forms\FormSubmission(['data' => [$fieldId => 'תומר']]);
    $html = (new PdfTemplateComposer())->renderHtml($template, $form, $submission);

    expect($html)->toContain('תומר')->toContain('dir="rtl"');
});

it('stamps a computed field, since computed values are stored with the answers', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);

    $template = new PdfTemplate(['name' => 'קבלה', 'zones' => [
        ['field_id' => 'total_computed', 'page' => 1, 'x' => 20, 'y' => 30],
    ]]);
    $submission = new \App\Models\Forms\FormSubmission(['data' => ['total_computed' => '1,250']]);

    expect((new PdfTemplateComposer())->renderHtml($template, $form, $submission))
        ->toContain('1,250');
});

it('escapes an answer rather than letting it into the document as markup', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, []);
    $fieldId = collect($form->properties)->firstWhere('type', 'text')['id'];

    $template = new PdfTemplate(['name' => 'חוזה', 'zones' => [
        ['field_id' => $fieldId, 'page' => 1, 'x' => 1, 'y' => 1],
    ]]);
    $submission = new \App\Models\Forms\FormSubmission([
        'data' => [$fieldId => '<script>alert(1)</script>'],
    ]);

    $html = (new PdfTemplateComposer())->renderHtml($template, $form, $submission);

    expect($html)->not->toContain('<script>')->toContain('&lt;script&gt;');
});
