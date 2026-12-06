<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Service\Plans\PlanPolicy;

/*
|--------------------------------------------------------------------------
| The record of what a save removed
|--------------------------------------------------------------------------
|
| `PlanPolicy::coerceProFormFlags()` deletes paid values from the payload
| before it is stored, and the save that does it is normally a background
| autosave. The response says so in `plan_strip_warnings`, but a response is
| gone the moment it is discarded — and the *second* save has nothing left to
| strip, so it reports nothing. Without a record on the form, an author who
| edited, let the timer run and closed the tab is never told at all.
|
*/

it('writes down which capabilities an update removed', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $payload = (new FormResource($form->fresh()))->toArray(request());
    $payload['no_branding'] = true;
    $payload['custom_code'] = '<script>console.log(1)</script>';

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])->assertSuccessful();

    expect($form->fresh()->plan_stripped_features)
        ->toContain('remove_branding')
        ->toContain('custom_code');
});

it('keeps what an earlier save removed when a later one takes something else', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $first = (new FormResource($form->fresh()))->toArray(request());
    $first['no_branding'] = true;
    $this->putJson(route('open.forms.update', $form), $first, ['If-Match' => $first['etag']])->assertSuccessful();

    $second = (new FormResource($form->fresh()))->toArray(request());
    $second['custom_css'] = 'body { color: red }';
    $this->putJson(route('open.forms.update', $form), $second, ['If-Match' => $second['etag']])->assertSuccessful();

    // Two saves, two losses, and the author has been told about neither.
    expect($form->fresh()->plan_stripped_features)
        ->toContain('remove_branding')
        ->toContain('custom_css');
});

it('does not touch updated_at, which other caches are keyed on', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $form->plan_stripped_features = null;
    $form->save();
    $before = $form->fresh()->updated_at;

    // Without this the write lands in the same second as the one above and the
    // assertion passes whether or not timestamps were held.
    $this->travel(5)->seconds();

    PlanPolicy::rememberStrippedFeatures(
        $form->fresh(),
        [['type' => 'plan_limit', 'code' => 'custom_css', 'feature' => 'custom_css']]
    );

    $fresh = $form->fresh();

    expect($fresh->plan_stripped_features)->toBe(['custom_css'])
        ->and($fresh->updated_at->equalTo($before))->toBeTrue();
});

it('reports only what the workspace still cannot carry', function () {
    $user = $this->actingAsTierUser('pro');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // Recorded while the plan was gone; the plan is back now.
    $form->plan_stripped_features = ['custom_css', 'sso'];
    $form->save();

    // Buying the plan back is the one moment nobody wants to be told what they
    // had lost, so the filter runs on read and no write is needed to clear it.
    expect(PlanPolicy::outstandingStrippedFeatures($form->fresh()))
        ->not->toContain('custom_css')
        ->toContain('sso');
});

it('shows the owner the record on the form they load', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $form->plan_stripped_features = ['custom_css'];
    $form->save();

    $this->getJson(route('open.forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJsonPath('plan_stripped_features', ['custom_css']);
});

it('does not name a workspace shortfall to whoever opens the form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);

    $form->plan_stripped_features = ['custom_css', 'secret_input'];
    $form->save();

    // `parent::toArray()` emits every attribute that is not hidden, and the
    // owner-only block never runs for a stranger — so the guard has to be on
    // the model, not on the resource.
    $this->actingAsGuest();

    $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJsonMissingPath('plan_stripped_features');
});

it('refuses to let the client write the record it is being shown', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $form->plan_stripped_features = ['custom_css'];
    $form->save();

    // Stated directly, because the endpoint below cannot prove it: the form
    // validator drops unknown keys before mass assignment is ever consulted,
    // so that request is refused twice and would still pass with the model
    // wide open. A client that could set this could also clear it, which is
    // the whole value of the record.
    expect((new Form())->isFillable('plan_stripped_features'))->toBeFalse();

    $payload = (new FormResource($form->fresh()))->toArray(request());
    $payload['plan_stripped_features'] = [];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])->assertSuccessful();

    expect($form->fresh()->plan_stripped_features)->toBe(['custom_css']);
});

it('clears the record when the author says they have read it', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $form->plan_stripped_features = ['custom_css', 'remove_branding'];
    $form->save();

    $this->deleteJson(route('open.forms.plan-stripped-features.dismiss', $form))
        ->assertSuccessful()
        ->assertJsonPath('form.plan_stripped_features', []);

    expect($form->fresh()->plan_stripped_features)->toBeNull();
});

it('does not let a stranger clear it', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    $form->plan_stripped_features = ['custom_css'];
    $form->save();

    // `actingAsUser()` logs in over the top, which a second call cannot do.
    $this->actingAs($this->createUser());

    $this->deleteJson(route('open.forms.plan-stripped-features.dismiss', $form))
        ->assertForbidden();

    expect($form->fresh()->plan_stripped_features)->toBe(['custom_css']);
});

/**
 * `outstandingStrippedFeatures()` asks `workspaceHasFeature()` using the stored
 * *code*, which is only correct while every emitted code is also a declared
 * feature key. Driven through the real coercion rather than read off the
 * tables: three of the four are keyed by feature, so comparing their keys to
 * themselves would pass whatever `coerceProFormFlags()` went on to emit — and
 * that function is where the code is actually chosen.
 */
it('emits only codes that name a feature the plan matrix declares', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $data = [
        'no_branding' => true,
        'enable_partial_submissions' => true,
        'enable_ip_tracking' => true,
        'editable_submissions' => true,
        'custom_code' => '<script>1</script>',
        'custom_css' => 'body{}',
        'seo_meta' => ['page_title' => 'x'],
        'redirect_url' => 'https://example.com',
        'database_fields_update' => ['a'],
        'properties' => [
            ['id' => 'a', 'name' => 'א', 'type' => 'text', 'secret_input' => true],
            ['id' => 'b', 'name' => 'ב', 'type' => 'url', 'file_upload' => true],
            ['id' => 'c', 'name' => 'ג', 'type' => 'text', 'generates_uuid' => true],
            ['id' => 'd', 'name' => 'ד', 'type' => 'text', 'generates_auto_increment_id' => true],
        ],
    ];

    $warnings = PlanPolicy::coerceProFormFlags($data, $workspace->fresh());

    expect($warnings)->not->toBeEmpty();

    $declared = PlanPolicy::declaredFeatureKeys();

    foreach ($warnings as $warning) {
        expect($warning['code'])->toBe(
            $warning['feature'],
            "strip code '{$warning['code']}' no longer names its own feature"
        );
        expect($warning['code'])->toBeIn(
            $declared,
            "strip code '{$warning['code']}' is not a declared feature, so the notice can never clear"
        );
    }

    // The payload above is meant to trip every rule; if it stops doing so the
    // loop still passes while covering less than it claims.
    expect(collect($warnings)->pluck('code')->unique())->toHaveCount(12);
});

/*
|--------------------------------------------------------------------------
| An untouched setting is not a loss
|--------------------------------------------------------------------------
|
| The editor initialises `analytics` to `{provider: null, tracking_id: null}`
| and posts it on every save. That is an *empty* analytics config — nobody
| chose a provider — but `FormCleaner` compared it to `[]` with `!==`, decided
| the shape difference was a paid value, and reported a capability as stripped.
| The result was an upsell toast on the very first save of a blank form, naming
| a feature the author had never opened.
|
*/

it('does not report analytics as stripped when no provider was chosen', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace, ['visibility' => 'draft']);

    $payload = (new FormResource($form))->toArray(request());
    // Exactly what `initForm()` sends for a form nobody has configured.
    $payload['analytics'] = ['provider' => null, 'tracking_id' => null];

    $response = $this->postJson(route('open.forms.store'), $payload)->assertSuccessful();

    expect($response->json('plan_strip_warnings'))->toBeNull();
    expect(Form::findOrFail($response->json('form.id'))->plan_stripped_features)->toBeNull();
});

it('still reports analytics as stripped when a provider was actually configured', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace, ['visibility' => 'draft']);

    $payload = (new FormResource($form))->toArray(request());
    $payload['analytics'] = ['provider' => 'google_analytics', 'tracking_id' => 'G-ABCDEF1234'];

    $response = $this->postJson(route('open.forms.store'), $payload)->assertSuccessful();

    expect(collect($response->json('plan_strip_warnings'))->pluck('code'))->toContain('analytics');
});

/**
 * The records the bug above already wrote outlive the fix: they drive a banner
 * that names a feature the author never opened, and it stays until dismissed
 * form by form. The migration clears them, keeping anything real recorded
 * alongside.
 */
it('clears the analytics records the old comparison wrote, keeping real ones', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $onlyFalse = $this->createForm($user, $workspace);
    $onlyFalse->plan_stripped_features = ['analytics'];
    $onlyFalse->save();

    $mixed = $this->createForm($user, $workspace);
    $mixed->plan_stripped_features = ['analytics', 'custom_css'];
    $mixed->save();

    $untouched = $this->createForm($user, $workspace);
    $untouched->plan_stripped_features = ['custom_css'];
    $untouched->save();

    (require base_path('database/migrations/2026_09_02_120000_clear_false_analytics_strip_records_from_forms.php'))->up();

    expect($onlyFalse->fresh()->plan_stripped_features)->toBeNull()
        ->and($mixed->fresh()->plan_stripped_features)->toBe(['custom_css'])
        ->and($untouched->fresh()->plan_stripped_features)->toBe(['custom_css']);
});

/**
 * The whole complaint, end to end: a form with a rich-text block and a submit
 * button, saved once, by someone on the free plan. Written against the literal
 * `initForm()` defaults rather than a `FormResource` round-trip, because the
 * bug was in a key the resource never round-trips wrong — it was in what the
 * *editor* posts, and only a copy of that payload can catch the next one.
 */
it('reports nothing at all when a free author saves a default form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $response = $this->postJson(route('open.forms.store'), [
        'title' => 'טופס יצירת קשר',
        'visibility' => 'public',
        'workspace_id' => $workspace->id,
        'properties' => [
            ['id' => 'intro', 'name' => 'כותרת', 'type' => 'nf-text', 'content' => '<h1>טופס יצירת קשר</h1>'],
            ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text', 'hidden' => false, 'required' => true],
        ],
        'presentation_style' => 'classic',
        'language' => 'he',
        'font_family' => null,
        'theme' => 'default',
        'width' => 'centered',
        'layout_rtl' => true,
        'dark_mode' => 'auto',
        'color' => '#3B82F6',
        'no_branding' => false,
        'uppercase_labels' => false,
        'transparent_background' => false,
        'closes_at' => null,
        'closed_text' => 'הטופס נסגר.',
        'auto_save' => true,
        'auto_focus' => true,
        'border_radius' => 'small',
        'size' => 'md',
        'show_progress_bar' => true,
        'submit_button_text' => null,
        're_fillable' => false,
        're_fill_button_text' => null,
        'submitted_text' => 'תודה!',
        'use_captcha' => false,
        'captcha_provider' => 'recaptcha',
        'max_submissions_count' => null,
        'max_submissions_reached_text' => 'הטופס מלא.',
        'submission_retention_value' => null,
        'submission_retention_unit' => null,
        'editable_submissions_button_text' => 'עריכת תגובה',
        'confetti_on_submission' => false,
        'success_template' => 'success',
        'success_cta_text' => null,
        'success_cta_url' => null,
        'can_be_indexed' => true,
        'seo_meta' => [],
        'settings' => [],
        'analytics' => ['provider' => null, 'tracking_id' => null],
    ])->assertSuccessful();

    expect($response->json('plan_strip_warnings'))->toBeNull();
    expect(Form::findOrFail($response->json('form.id'))->plan_stripped_features)->toBeNull();
});
