<?php

use App\Models\Forms\Form;
use App\Models\Forms\PdfTemplate;
use App\Models\Integration\FormIntegration;

/*
|--------------------------------------------------------------------------
| A duplicate and its source are separate forms, including on the way out
|--------------------------------------------------------------------------
|
| Now that duplicating carries integrations and PDF templates over, the copy
| holds rows that look exactly like the source's. The failure mode this file
| guards is the expensive one: deleting the throwaway copy quietly taking the
| original's integrations with it, which the author would only discover when
| submissions stopped being delivered.
|
| Isolation is structural — every child relation is keyed on `form_id`, and
| `Form::booted()` cascades through `$form->integrations()`, so the blast
| radius is one form by construction. These tests pin that, because the
| cascade is exactly the kind of code someone later "optimises" into a
| `whereIn` over something broader.
|
*/

function deleteIsolationFixture(): array
{
    $user = test()->actingAsProUser();
    $workspace = test()->createUserWorkspace($user);

    return [$user, $workspace, test()->createForm($user, $workspace, [])];
}

function makeIsolationIntegration(int $formId, string $integrationId, array $data = []): FormIntegration
{
    return FormIntegration::create([
        'form_id' => $formId,
        'integration_id' => $integrationId,
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => $data,
    ]);
}

/**
 * Gives the source form one of everything a duplicate now inherits, plus a
 * zapier row that duplication deliberately leaves behind, then duplicates it.
 *
 * @return array{0: Form, 1: Form}  [source, copy]
 */
function sourceWithCopy(): array
{
    [, , $form] = deleteIsolationFixture();

    makeIsolationIntegration($form->id, 'email', ['send_to' => 'ops@example.test']);
    makeIsolationIntegration($form->id, 'webhook', ['webhook_url' => 'https://hooks.example.test/keep']);
    // Not copied onto the duplicate — so it is the clearest possible probe
    // that a cascade wandering off the copy would have to have touched the
    // source to reach it.
    makeIsolationIntegration($form->id, 'zapier', ['hook_url' => 'https://hooks.zapier.test/keep']);

    $form->pdfTemplates()->create(['name' => 'חוזה', 'zones' => []]);

    $copyId = test()->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->json('new_form.id');

    return [$form->fresh(), Form::findOrFail($copyId)];
}

/**
 * Everything the source owned, still owned by the source and still live.
 */
function expectSourceIntact(Form $source): void
{
    $source = Form::withTrashed()->find($source->id);

    expect($source)->not->toBeNull()
        ->and($source->deleted_at)->toBeNull();

    $integrations = FormIntegration::where('form_id', $source->id)->get();

    expect($integrations)->toHaveCount(3)
        ->and($integrations->pluck('integration_id')->sort()->values()->all())
        ->toBe(['email', 'webhook', 'zapier'])
        ->and($integrations->whereNotNull('deleted_at'))->toHaveCount(0);

    expect(PdfTemplate::where('form_id', $source->id)->count())->toBe(1);
}

it('leaves the source untouched when the duplicate is moved to trash', function () {
    [$source, $copy] = sourceWithCopy();

    $this->deleteJson(route('open.forms.destroy', $copy->id), ['expected_revision' => $copy->definition_revision])->assertSuccessful();

    // The copy went to trash and took its own integrations with it...
    expect(Form::find($copy->id))->toBeNull()
        ->and(FormIntegration::where('form_id', $copy->id)->count())->toBe(0)
        ->and(FormIntegration::withTrashed()->where('form_id', $copy->id)->count())->toBe(2);

    // ...and the source noticed nothing.
    expectSourceIntact($source);
});

it('leaves the source untouched when the duplicate is permanently deleted', function () {
    [$source, $copy] = sourceWithCopy();

    $this->deleteJson(route('open.forms.destroy', $copy->id), ['expected_revision' => $copy->definition_revision])->assertSuccessful();
    $this->deleteJson(route('open.forms.force-delete', $copy->slug), ['expected_revision' => $copy->fresh()->definition_revision])->assertNoContent();

    // The form row goes. Its integration rows are deliberately left
    // soft-deleted rather than purged: `form_integrations.form_id` has no FK
    // constraint, while `morning_document_issuances.form_integration_id` *is*
    // `cascadeOnDelete`. Hard-deleting them would take the invoice issuance
    // ledger with it, and that ledger has to outlive the form.
    //
    // The copy's `pdf_templates` are not asserted here: they go by DB cascade,
    // and `phpunit.xml` sets `DB_FOREIGN_KEYS=(false)`, so the suite cannot
    // observe a cascade either way. What matters for this file — that the
    // *source's* templates survive — is checked by `expectSourceIntact()`.
    expect(Form::withTrashed()->find($copy->id))->toBeNull()
        ->and(FormIntegration::where('form_id', $copy->id)->count())->toBe(0)
        ->and(FormIntegration::withTrashed()->where('form_id', $copy->id)->count())->toBe(2);

    expectSourceIntact($source);
});

it('does not resurrect anything of the source when the duplicate is restored', function () {
    [$source, $copy] = sourceWithCopy();

    // A row the author deleted on purpose, before any of this. Restoring the
    // *copy* must not bring it back, and neither must anything else.
    $retired = FormIntegration::where('form_id', $source->id)->where('integration_id', 'webhook')->first();
    $retired->delete();

    $this->deleteJson(route('open.forms.destroy', $copy->id), ['expected_revision' => $copy->definition_revision])->assertSuccessful();
    $this->postJson(route('open.forms.restore', $copy->slug), ['expected_revision' => $copy->fresh()->definition_revision])->assertSuccessful();

    expect(Form::find($copy->id))->not->toBeNull()
        ->and(FormIntegration::where('form_id', $copy->id)->count())->toBe(2);

    expect(FormIntegration::find($retired->id))->toBeNull();
    expect(FormIntegration::where('form_id', $source->id)->count())->toBe(2);
});

it('gives the duplicate its own identity, so slug-addressed routes cannot cross over', function () {
    [$source, $copy] = sourceWithCopy();

    // `force-delete` and `restore` resolve their target with
    // `whereSlug($slug)->firstOrFail()`, not by id. A duplicate that shared
    // its source's slug would mean "permanently delete this copy" could
    // resolve to the original — so slug distinctness is load-bearing for
    // delete isolation, not just for public URLs.
    expect($copy->id)->not->toBe($source->id)
        ->and($copy->slug)->not->toBe($source->slug)
        ->and($copy->slug)->not->toBeEmpty();

    expect(Form::whereSlug($copy->slug)->count())->toBe(1);
});

it('leaves the duplicate untouched when the source is deleted', function () {
    [$source, $copy] = sourceWithCopy();

    $sourceSlug = $source->slug;

    $this->deleteJson(route('open.forms.destroy', $source->id), ['expected_revision' => $source->definition_revision])->assertSuccessful();
    $this->deleteJson(route('open.forms.force-delete', $sourceSlug), ['expected_revision' => $source->fresh()->definition_revision])->assertNoContent();

    // Deleting the original a copy was taken from is the more common order of
    // events, and the copy is now the only surviving record of the setup.
    expect(Form::find($copy->id))->not->toBeNull()
        ->and(FormIntegration::where('form_id', $copy->id)->count())->toBe(2)
        ->and(PdfTemplate::where('form_id', $copy->id)->count())->toBe(1);
});
