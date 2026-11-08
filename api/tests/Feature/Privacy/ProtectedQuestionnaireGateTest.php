<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Service\Privacy\FormPrivacyPolicy;

/*
|--------------------------------------------------------------------------
| Who may turn a questionnaire protected, and what it costs them to
|--------------------------------------------------------------------------
|
| `ProtectedQuestionnaireTest` proves the preset suppresses what it claims to
| once it is on. This file covers the way in: who is admitted, what has to be
| decided first, and — the part with real teeth — what happens to the owner's
| existing configuration while protection is active.
|
| That last one is the promise the whole design rests on. The preset masks
| reads instead of overwriting stored settings, so "turn it off and everything
| comes back" is what makes it safe to try. The editor round-trips the entire
| form on every save, which means a single unrelated edit is enough to write
| the mask back over the real values and quietly destroy that promise. It would
| not fail visibly. It would fail months later, at exactly the moment the owner
| trusted it.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);
});

/**
 * A payload shaped the way the editor sends one: the whole form, serialized
 * through the same resource the client renders from — masked values included.
 */
function formUpdatePayload(Form $form, array $overrides = []): array
{
    $form->refresh();

    return array_merge((new FormResource($form))->toArray(request()), [
        'expected_revision' => $form->definition_revision,
    ], $overrides);
}

it('refuses to protect a questionnaire on the free tier', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->putJson(route('open.forms.update', $form), formUpdatePayload($form, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
        'submission_retention_value' => 30,
        'submission_retention_unit' => 'day',
    ]))->assertStatus(422)->assertJsonValidationErrors('privacy_preset');

    expect($form->fresh()->privacy_preset)->toBeNull();
});

it('admits a basic workspace to protect a questionnaire', function () {
    $user = $this->createUserOnTier('basic');
    $this->actingAs($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->putJson(route('open.forms.update', $form), formUpdatePayload($form, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
        'submission_retention_value' => 30,
        'submission_retention_unit' => 'day',
    ]))->assertSuccessful();

    expect($form->fresh()->privacy_preset)->toBe(FormPrivacyPolicy::PRESET_PROTECTED);
});

it('refuses a protected questionnaire that has made no decision about deletion', function () {
    $user = $this->createUserOnTier('basic');
    $this->actingAs($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // Collecting less and then keeping it forever is not protection.
    $this->putJson(route('open.forms.update', $form), formUpdatePayload($form, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
        'submission_retention_value' => null,
        'submission_retention_unit' => null,
    ]))->assertStatus(422)->assertJsonValidationErrors([
        'privacy_retention_justification',
        'privacy_retention_owner',
    ]);

    expect($form->fresh()->privacy_preset)->toBeNull();
});

it('accepts indefinite retention when the decision is justified and owned', function () {
    $user = $this->createUserOnTier('basic');
    $this->actingAs($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->putJson(route('open.forms.update', $form), formUpdatePayload($form, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
        'submission_retention_value' => null,
        'submission_retention_unit' => null,
        'privacy_retention_justification' => 'תיק רפואי — חובת שמירה על פי דין.',
        'privacy_retention_owner' => 'ד"ר רות לוי',
    ]))->assertSuccessful();

    expect($form->fresh()->privacy_preset)->toBe(FormPrivacyPolicy::PRESET_PROTECTED);
});

it('keeps the owner settings a later save would otherwise overwrite with the mask', function () {
    $user = $this->createUserOnTier('basic');
    $this->actingAs($user);
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'enable_ip_tracking' => true,
        'auto_save' => true,
        'enable_partial_submissions' => true,
        'analytics' => ['provider' => 'google_analytics', 'tracking_id' => 'G-REALVALUE'],
    ]);

    $this->putJson(route('open.forms.update', $form), formUpdatePayload($form, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
        'submission_retention_value' => 30,
        'submission_retention_unit' => 'day',
    ]))->assertSuccessful();

    // The editor now reloads the masked form and the owner renames it. This
    // is the save that used to destroy the stored configuration.
    $form->refresh();
    $this->putJson(route('open.forms.update', $form), formUpdatePayload($form, [
        'title' => 'שם חדש לטופס',
    ]))->assertSuccessful();

    $stored = Form::findOrFail($form->id)->privacyMaskedOriginals();

    expect($stored['enable_ip_tracking'])->toBeTrue()
        ->and($stored['auto_save'])->toBeTrue()
        ->and($stored['enable_partial_submissions'])->toBeTrue()
        ->and(data_get($stored, 'analytics.tracking_id'))->toBe('G-REALVALUE');
});

it('restores the owner configuration when protection is switched off', function () {
    $user = $this->createUserOnTier('basic');
    $this->actingAs($user);
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'enable_ip_tracking' => true,
        'analytics' => ['provider' => 'google_analytics', 'tracking_id' => 'G-REALVALUE'],
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
        'submission_retention_value' => 30,
        'submission_retention_unit' => 'day',
    ]);

    expect($form->enable_ip_tracking)->toBeFalse();

    $this->putJson(route('open.forms.update', $form), formUpdatePayload($form, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_STANDARD,
    ]))->assertSuccessful();

    $restored = Form::findOrFail($form->id);

    expect($restored->enable_ip_tracking)->toBeTrue()
        ->and(data_get($restored->analytics, 'tracking_id'))->toBe('G-REALVALUE');
});

it('stamps activation server side and refuses a client supplied timestamp', function () {
    $user = $this->createUserOnTier('basic');
    $this->actingAs($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->putJson(route('open.forms.update', $form), formUpdatePayload($form, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
        'submission_retention_value' => 30,
        'submission_retention_unit' => 'day',
        // A reader uses this boundary to tell which records predate
        // protection. A client that could set it could date that wrongly and
        // make the history read as more private than it was.
        'privacy_activated_at' => '2001-01-01T00:00:00Z',
    ]))->assertSuccessful();

    $activated = $form->fresh()->privacy_activated_at;

    expect($activated)->not->toBeNull()
        ->and($activated->year)->toBe(now()->year);
});

it('clears the activation boundary when protection is switched off', function () {
    $user = $this->createUserOnTier('basic');
    $this->actingAs($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
        'privacy_activated_at' => now()->subMonth(),
        'submission_retention_value' => 30,
        'submission_retention_unit' => 'day',
    ]);

    $this->putJson(route('open.forms.update', $form), formUpdatePayload($form, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_STANDARD,
    ]))->assertSuccessful();

    // A later reactivation must not inherit a boundary from a previous
    // protected period, which would claim protection over records collected
    // in the gap.
    expect($form->fresh()->privacy_activated_at)->toBeNull();
});

it('lets a downgraded workspace keep editing a form it can no longer protect', function () {
    $user = $this->createUserOnTier('basic');
    $this->actingAs($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'privacy_preset' => FormPrivacyPolicy::PRESET_PROTECTED,
        'submission_retention_value' => 30,
        'submission_retention_unit' => 'day',
    ]);

    // The subscription lapses. Refusing every subsequent save would strand the
    // owner: unable to edit, and unable to turn off the thing blocking them.
    $user->subscriptions()->delete();
    $user->flush();
    $workspace->refresh();

    $this->putJson(route('open.forms.update', $form), formUpdatePayload($form, [
        'title' => 'שם חדש לטופס',
    ]))->assertSuccessful();

    expect($form->fresh()->title)->toBe('שם חדש לטופס');
});

it('rejects a preset it does not recognise instead of silently ignoring it', function () {
    $user = $this->createUserOnTier('basic');
    $this->actingAs($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // An unrecognised value reads back as "standard", so accepting it would
    // show the owner a setting that does nothing.
    $this->putJson(route('open.forms.update', $form), formUpdatePayload($form, [
        'privacy_preset' => 'maximum-super-private',
    ]))->assertStatus(422)->assertJsonValidationErrors('privacy_preset');
});
