<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\SignedQuotaGate;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| A form nobody can complete says so before it is filled in
|--------------------------------------------------------------------------
|
| When every completion of a form must be signed and the account has no
| signed documents left, the public form shows the neutral "unavailable"
| state when it loads, instead of refusing the respondent at the very end.
| The payload says only that: one boolean, no numbers, no plan. Anything less
| certain (an optional signature, one logic can hide, a page that can be
| skipped) stays with the exact refusal at submit.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);
    Cache::flush();
    $this->travelTo(Carbon::parse('2026-10-14 10:00:00'));
});

function gateForm(User $owner, Workspace $workspace, array $signature = [], array $extraProperties = []): Form
{
    $form = test()->createForm($owner, $workspace, ['visibility' => 'public']);
    $form->properties = array_merge($form->properties, $extraProperties, [[
        'id' => 'signature_'.Str::random(6),
        'name' => 'Signature',
        'type' => 'signature',
        'required' => true,
        ...$signature,
    ]]);
    $form->save();

    return $form->fresh();
}

function gateConsume(Form $form, int $count): void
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

function gatePublicPayload(Form $form): array
{
    return test()->getJson(route('forms.show', $form->slug))->assertOk()->json();
}

it('knows when every completion must be signed', function (array $signature, array $extra, bool $expected) {
    $owner = $this->createUser();
    $form = gateForm($owner, $this->createUserWorkspace($owner), $signature, $extra);

    expect(SignedQuotaGate::everyCompletionSigns($form))->toBe($expected);
})->with([
    'a required, visible signature' => [[], [], true],
    'an optional signature' => [['required' => false], [], false],
    'a hidden signature' => [['hidden' => true], [], false],
    'a disabled signature' => [['disabled' => true], [], false],
    'a signature logic can hide' => [['logic' => ['conditions' => null, 'actions' => ['hide-block']]], [], false],
    'a signature logic can make optional' => [['logic' => ['conditions' => null, 'actions' => ['make-it-optional']]], [], false],
    'a signature on a form whose pages can be skipped' => [[], [[
        'id' => 'break_'.Str::random(4),
        'name' => 'Page break',
        'type' => 'nf-page-break',
        'logic' => ['conditions' => null, 'actions' => ['skip-to-page'], 'skipTo' => 'somewhere'],
    ]], false],
]);

it('knows a signing flow with no start rule routes every response', function () {
    $owner = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['visibility' => 'public']);
    DB::table('forms')->where('id', $form->id)->update(['signing_flow_enabled' => true]);
    FormSigningStep::factory()->forForm($form)->atOrder(1)->create(['assigned_email' => 'manager@example.test']);

    expect(SignedQuotaGate::everyCompletionSigns($form->fresh()))->toBeTrue();

    $settings = ['start_conditions' => [
        'operatorIdentifier' => 'and',
        'children' => [[
            'identifier' => 'name',
            'value' => [
                'operator' => 'equals',
                'property_meta' => ['id' => 'name', 'type' => 'text'],
                'value' => 'yes',
            ],
        ]],
    ]];
    DB::table('forms')->where('id', $form->id)->update(['signing_flow_settings' => json_encode($settings)]);

    expect(SignedQuotaGate::everyCompletionSigns($form->fresh()))->toBeFalse();
});

it('shows the form as unavailable at load only once every completion would be refused', function () {
    $owner = $this->createUser();
    $form = gateForm($owner, $this->createUserWorkspace($owner));
    gateConsume($form, 4);

    expect(gatePublicPayload($form)['temporarily_unavailable'])->toBeFalse();

    gateConsume($form, 1);
    Cache::flush();

    $payload = gatePublicPayload($form);
    expect($payload['temporarily_unavailable'])->toBeTrue()
        // One boolean: nothing about the owner's allowance or plan.
        ->and($payload['workspace'])->not->toHaveKeys(['signed_submissions_used', 'signed_submissions_limit', 'plan_tier'])
        ->and(json_encode($payload))->not->toContain('signed_submissions');
});

it('leaves a form with an optional signature to the exact refusal at submit', function () {
    $owner = $this->createUser();
    $form = gateForm($owner, $this->createUserWorkspace($owner), ['required' => false]);
    gateConsume($form, 5);

    expect(gatePublicPayload($form)['temporarily_unavailable'])->toBeFalse();
});

it('reuses the load-time count for a minute, while submit-time stays exact', function () {
    $owner = $this->createUser();
    $form = gateForm($owner, $this->createUserWorkspace($owner));
    gateConsume($form, 4);
    expect(gatePublicPayload($form)['temporarily_unavailable'])->toBeFalse();

    gateConsume($form, 1);
    expect(gatePublicPayload($form)['temporarily_unavailable'])->toBeFalse();

    $this->travel(SignedQuotaGate::USED_CACHE_SECONDS + 1)->seconds();
    expect(gatePublicPayload($form)['temporarily_unavailable'])->toBeTrue();
});

it('opens the form again the moment the owner upgrades', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = gateForm($owner, $workspace);
    gateConsume($form, 5);
    expect(gatePublicPayload($form)['temporarily_unavailable'])->toBeTrue();

    // As the subscription webhook does: a new plan, and the cached tier
    // dropped. Its queued follow-up work is not what is under test.
    Queue::fake();
    $this->createUserOnTier('lite', $owner);
    $workspace->flush();

    expect(gatePublicPayload($form)['temporarily_unavailable'])->toBeFalse();
});

it('opens the form again the moment the allowance resets', function () {
    $owner = $this->createUser();
    $form = gateForm($owner, $this->createUserWorkspace($owner));
    gateConsume($form, 5);
    expect(gatePublicPayload($form)['temporarily_unavailable'])->toBeTrue();

    $this->travelTo(Carbon::parse('2026-11-01 00:00:30'));

    expect(gatePublicPayload($form)['temporarily_unavailable'])->toBeFalse();
});

it('never marks a form unavailable on an unlimited plan', function () {
    $owner = $this->createProUser();
    $form = gateForm($owner, $this->createUserWorkspace($owner));
    gateConsume($form, 50);

    expect(gatePublicPayload($form)['temporarily_unavailable'])->toBeFalse();
});

it('is never served from a shared cache, so a form reopens as soon as it can be signed', function () {
    $owner = $this->createUser();
    $form = gateForm($owner, $this->createUserWorkspace($owner));

    $cacheControl = (string) $this->getJson(route('forms.show', $form->slug))->assertOk()->headers->get('Cache-Control');

    expect($cacheControl)->toContain('private')
        ->and($cacheControl)->not->toContain('public')
        ->and($cacheControl)->not->toContain('s-maxage');
});

