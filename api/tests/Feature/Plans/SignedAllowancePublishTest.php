<?php

use App\Http\Resources\FormResource;
use App\Http\Resources\WorkspaceResource;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\SignedAllowance;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| The signed-document allowance, stated when a signature form goes live
|--------------------------------------------------------------------------
|
| Publishing a form that collects signatures is the moment to say what the
| account's signed documents allow and what happens when they run out. Every
| publish path states the balance (`signed_allowance`), none of them is ever
| refused for it, and a form that cannot be signed is not mentioned at all.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'plans.quota_alert_thresholds' => [100, 80],
    ]);
});

function allowanceSignatureProperty(): array
{
    return ['id' => 'signature_'.Str::random(6), 'name' => 'Signature', 'type' => 'signature', 'required' => true];
}

function allowanceSignatureForm(User $owner, Workspace $workspace, array $attributes = []): Form
{
    $form = test()->createForm($owner, $workspace, ['visibility' => 'draft', ...$attributes]);
    $form->properties = array_merge($form->properties, [allowanceSignatureProperty()]);
    $form->save();

    return $form->fresh();
}

function allowanceConsume(Form $form, int $count): void
{
    for ($i = 0; $i < $count; $i++) {
        FormSubmission::forceCreate([
            'form_id' => $form->id,
            'data' => [],
            'status' => FormSubmission::STATUS_COMPLETED,
            'is_signed' => true,
        ]);
    }
}

it('states the balance, how urgent it is and the next plan on every metered tier', function (string $tier, int $used, string $state, ?string $target, int $limit) {
    $owner = $tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier);
    $workspace = $this->createUserWorkspace($owner);
    allowanceConsume($this->createForm($owner, $workspace), $used);

    $allowance = SignedAllowance::forWorkspace($workspace->fresh());

    expect($allowance)->toMatchArray([
        'limit' => $limit,
        'used' => $used,
        'remaining' => max(0, $limit - $used),
        'state' => $state,
        'target_plan' => $target,
    ]);
})->with([
    'Free, plenty left' => ['free', 3, 'ok', 'lite', 5],
    'Free, at 80%' => ['free', 4, 'low', 'lite', 5],
    'Free, used up' => ['free', 5, 'exhausted', 'lite', 5],
    'Lite, at 80%' => ['lite', 20, 'low', 'basic', 25],
    'Basic, plenty left' => ['basic', 10, 'ok', 'pro', 150],
    'Pro, used up' => ['pro', 500, 'exhausted', 'enterprise', 500],
]);

it('says when a Free allowance resets', function () {
    $this->travelTo(Carbon::parse('2026-10-14 10:00:00'));
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);

    $allowance = SignedAllowance::forWorkspace($workspace);

    expect($allowance['window'])->toBe('month')
        ->and(Carbon::parse($allowance['resets_at'])->toDateString())->toBe('2026-11-01');
});

it('states nothing where there is nothing to run out', function () {
    $unlimited = $this->createProUser();
    expect(SignedAllowance::forWorkspace($this->createUserWorkspace($unlimited)))->toBeNull();

    config(['formy.pricing_enabled' => false]);
    $free = $this->createUser();
    expect(SignedAllowance::forWorkspace($this->createUserWorkspace($free)))->toBeNull();
});

it('states the balance when the dashboard publishes a signature form, and publishes it even with none left', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = allowanceSignatureForm($owner, $workspace);
    allowanceConsume($form, 5);

    $response = $this->patchJson(route('open.dashboard.forms.visibility', $form), [
        'expected_revision' => $form->definition_revision,
        'visibility' => 'public',
    ])->assertSuccessful();

    expect($form->fresh()->visibility)->toBe('public')
        ->and($response->json('visibility'))->toBe('public')
        ->and($response->json('collects_signatures'))->toBeTrue()
        ->and($response->json('signed_allowance'))->toMatchArray([
            'limit' => 5,
            'used' => 5,
            'remaining' => 0,
            'state' => 'exhausted',
            'target_plan' => 'lite',
        ]);
});

it('says nothing about signed documents for a form nobody signs', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['visibility' => 'draft']);

    $response = $this->patchJson(route('open.dashboard.forms.visibility', $form), [
        'expected_revision' => $form->definition_revision,
        'visibility' => 'public',
    ])->assertSuccessful();

    expect($response->json())->not->toHaveKey('signed_allowance')
        ->and($response->json('collects_signatures'))->toBeFalse();
});

it('states the balance when the editor publishes a signature form, and not on later saves', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = allowanceSignatureForm($owner, $workspace);
    allowanceConsume($form, 2);

    $payload = (new FormResource($form))->toArray(request());
    $payload['visibility'] = 'public';
    $published = $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();

    expect($published->json('signed_allowance'))->toMatchArray(['used' => 2, 'remaining' => 3, 'state' => 'ok'])
        ->and($published->json('form'))->not->toHaveKey('signed_allowance');

    $live = $form->fresh();
    $payload = (new FormResource($live))->toArray(request());
    $payload['title'] = 'שם חדש';
    $this->putJson(route('open.forms.update', $live), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful()
        ->assertJsonMissingPath('signed_allowance');
});

it('states the balance when a live form starts collecting signatures', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['visibility' => 'public']);

    $payload = (new FormResource($form))->toArray(request());
    $payload['properties'][] = allowanceSignatureProperty();
    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful()
        ->assertJsonPath('signed_allowance.limit', 5);
});

it('states the balance when a signature form is created public', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $candidate = $this->makeForm($owner, $workspace, ['visibility' => 'public']);
    $candidate->properties = array_merge($candidate->properties, [allowanceSignatureProperty()]);

    $response = $this->postJson(route('open.forms.store'), (new FormResource($candidate))->toArray(request()))
        ->assertSuccessful();

    expect(Form::findOrFail($response->json('form.id'))->visibility)->toBe('public')
        ->and($response->json('signed_allowance.state'))->toBe('ok');
});

it('states the balance once for a bulk publish, naming the forms that collect signatures', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $signing = allowanceSignatureForm($owner, $workspace);
    $plain = $this->createForm($owner, $workspace, ['visibility' => 'draft']);
    allowanceConsume($signing, 4);

    $response = $this->postJson(route('open.forms.bulk', $workspace->id), [
        'action' => 'publish',
        'ids' => [$signing->id, $plain->id],
        'expected_revisions' => [$signing->id => $signing->definition_revision, $plain->id => $plain->fresh()->definition_revision],
    ])->assertSuccessful();

    expect($response->json('updated'))->toBe(2)
        ->and($response->json('signature_form_ids'))->toBe([$signing->id])
        ->and($response->json('signed_allowance'))->toMatchArray(['used' => 4, 'state' => 'low', 'target_plan' => 'lite']);
});

it('says nothing after a bulk publish of forms nobody signs', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $plain = $this->createForm($owner, $workspace, ['visibility' => 'draft']);

    $this->postJson(route('open.forms.bulk', $workspace->id), [
        'action' => 'publish',
        'ids' => [$plain->id],
        'expected_revisions' => [$plain->id => $plain->definition_revision],
    ])->assertSuccessful()
        ->assertJsonMissingPath('signed_allowance')
        ->assertJsonMissingPath('signature_form_ids');
});

it('states the balance when a live signature form is duplicated', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = allowanceSignatureForm($owner, $workspace, ['visibility' => 'public']);

    $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJsonPath('signed_allowance.limit', 5);
});

it('states the balance when a live signature form comes back from the trash', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = allowanceSignatureForm($owner, $workspace, ['visibility' => 'public']);
    allowanceConsume($form, 4);
    $form->delete();

    $this->postJson(route('open.forms.restore', ['slug' => $form->slug]), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJsonPath('signed_allowance.used', 4)
        ->assertJsonPath('signed_allowance.state', 'low');
});

it('states the balance once for a bulk restore, naming the live forms that collect signatures', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $live = allowanceSignatureForm($owner, $workspace, ['visibility' => 'public']);
    $draft = allowanceSignatureForm($owner, $workspace);
    $plain = $this->createForm($owner, $workspace, ['visibility' => 'public']);
    foreach ([$live, $draft, $plain] as $form) {
        $form->delete();
    }

    $response = $this->postJson(route('open.workspaces.forms.trashed.restore-bulk', ['workspace' => $workspace->id]), [
        'slugs' => [$live->slug, $draft->slug, $plain->slug],
        'expected_revisions' => collect([$live, $draft, $plain])->mapWithKeys(fn (Form $form) => [$form->id => $form->definition_revision])->all(),
    ])->assertSuccessful();

    expect($response->json('restored'))->toBe(3)
        ->and($response->json('signature_form_ids'))->toBe([$live->id])
        ->and($response->json('signed_allowance.limit'))->toBe(5);
});

it('says nothing about signed documents after restoring forms nobody signs', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $plain = $this->createForm($owner, $workspace, ['visibility' => 'public']);
    $plain->delete();

    $this->postJson(route('open.forms.restore', ['slug' => $plain->slug]), ['expected_revision' => $plain->definition_revision])
        ->assertSuccessful()
        ->assertJsonMissingPath('signed_allowance');

    $other = $this->createForm($owner, $workspace, ['visibility' => 'public']);
    $other->delete();
    $this->postJson(route('open.workspaces.forms.trashed.restore-bulk', ['workspace' => $workspace->id]), [
        'slugs' => [$other->slug],
        'expected_revisions' => [$other->id => $other->definition_revision],
    ])->assertSuccessful()
        ->assertJsonMissingPath('signed_allowance')
        ->assertJsonMissingPath('signature_form_ids');
});

it('tells the dashboard list which forms collect signatures without loading their fields', function () {
    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $signing = allowanceSignatureForm($owner, $workspace, ['visibility' => 'public']);
    $plain = $this->createForm($owner, $workspace, ['visibility' => 'public']);
    $flow = $this->createForm($owner, $workspace, ['visibility' => 'public']);
    DB::table('forms')->where('id', $flow->id)->update(['signing_flow_enabled' => true]);

    $rows = collect($this->getJson(route('open.workspaces.forms.index', $workspace->id))->assertSuccessful()->json('data'))
        ->keyBy('id');

    expect($rows[$signing->id]['collects_signatures'])->toBeTrue()
        ->and($rows[$plain->id]['collects_signatures'])->toBeFalse()
        ->and($rows[$flow->id]['collects_signatures'])->toBeTrue()
        ->and($rows[$signing->id])->not->toHaveKey('properties');
});

it('selects the same forms with the database as the definition says', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $signing = allowanceSignatureForm($owner, $workspace);
    $plain = $this->createForm($owner, $workspace);

    expect(Form::query()->whereKey([$signing->id, $plain->id])->collectingSignatures()->pluck('id')->all())
        ->toBe([$signing->id])
        ->and(Form::collectsSignaturesSql('pgsql'))->toContain('json_array_elements', "json_typeof(forms.properties::json) = 'array'")
        ->and(Form::collectsSignaturesSql('mysql'))->toContain('JSON_CONTAINS');
});

it('tells the workspace when the allowance resets, and whether the signed-in user is its quota owner', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $coAdmin = $this->createUser();
    $member = $this->createUser();
    $workspace->users()->attach($coAdmin->id, ['role' => 'admin']);
    $workspace->users()->attach($member->id, ['role' => 'user']);

    // Read as each person would: the resource answers for the request's user.
    $read = function (User $user) use ($workspace) {
        $request = Request::create('/open/workspaces');
        $request->setUserResolver(fn () => $user);

        return (new WorkspaceResource($workspace->fresh()))->toArray($request);
    };

    $asOwner = $read($owner);
    expect($asOwner['is_quota_owner'])->toBeTrue()
        ->and($asOwner['signed_submissions_window'])->toBe('period')
        ->and($asOwner['signed_submissions_resets_at'])->not->toBeNull();

    expect($read($coAdmin)['is_quota_owner'])->toBeFalse()
        ->and($read($member)['is_quota_owner'])->toBeFalse();
});
