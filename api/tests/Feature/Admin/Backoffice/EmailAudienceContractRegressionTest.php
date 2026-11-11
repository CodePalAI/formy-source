<?php

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailSegment;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\BillingHelper;
use App\Service\Email\EmailAudienceResolver;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

beforeEach(function () {
    Mail::fake();
    $admin = User::factory()->create(['email' => 'audience-admin@example.test']);
    config()->set('opnform.admin_emails', [$admin->email]);
    $this->actingAs($admin);
    $this->template = EmailTemplate::factory()->create();
});

it('fails closed and rejects malformed audiences on every authoring endpoint', function (array $filter) {
    expect(app(EmailAudienceResolver::class)->count($filter))->toBe(0);

    $this->postJson(route('admin.backoffice.email-broadcasts.preview'), [
        'filter' => $filter,
    ])->assertUnprocessable()->assertJsonValidationErrors('filter');

    $segmentPayload = ['key' => 'audience.regression', 'name' => 'Restricted', 'filter' => $filter];
    $this->postJson(route('admin.backoffice.email-segments.store'), $segmentPayload)
        ->assertUnprocessable()->assertJsonValidationErrors('filter');

    $segment = EmailSegment::factory()->create();
    $this->putJson(route('admin.backoffice.email-segments.update', $segment->uuid), $segmentPayload)
        ->assertUnprocessable()->assertJsonValidationErrors('filter');

    $broadcastPayload = [
        'name' => 'Restricted broadcast',
        'template_key' => $this->template->key,
        'audience_filter' => $filter,
    ];
    $this->postJson(route('admin.backoffice.email-broadcasts.store'), $broadcastPayload)
        ->assertUnprocessable()->assertJsonValidationErrors('audience_filter');

    $broadcast = EmailBroadcast::factory()->create(['template_key' => $this->template->key]);
    $this->putJson(route('admin.backoffice.email-broadcasts.update', $broadcast->uuid), $broadcastPayload)
        ->assertUnprocessable()->assertJsonValidationErrors('audience_filter');
})->with([
    'missing clause list' => [[]],
    'null clause list' => [['all' => null]],
    'string clause list' => [['all' => 'invalid']],
    'keyed clause list' => [['all' => ['key' => 'plan', 'value' => ['free']]]],
    'non-array clause' => [['all' => ['invalid']]],
    'dropped clause next to a valid clause' => [['all' => [['key' => 'plan', 'value' => ['free']], null]]],
    'missing key' => [['all' => [['value' => true]]]],
    'missing value' => [['all' => [['key' => 'email_verified']]]],
    'unknown root operation' => [['all' => [], 'any' => [['key' => 'plan', 'value' => ['free']]]]],
    'unknown clause property' => [['all' => [['key' => 'plan', 'value' => ['free'], 'operator' => 'not']]]],
    'unknown tier' => [['all' => [['key' => 'plan', 'value' => ['nonexistent-tier']]]]],
    'mixed valid and unknown tiers' => [['all' => [['key' => 'plan', 'value' => ['free', 'nonexistent-tier']]]]],
    'scalar tier' => [['all' => [['key' => 'plan', 'value' => 'free']]]],
    'empty tiers' => [['all' => [['key' => 'plan', 'value' => []]]]],
    'unknown subscription status' => [['all' => [['key' => 'subscription_status', 'value' => ['invalid']]]]],
    'null boolean' => [['all' => [['key' => 'email_verified', 'value' => null]]]],
    'invalid boolean' => [['all' => [['key' => 'has_published_form', 'value' => 'invalid']]]],
    'array boolean' => [['all' => [['key' => 'has_submissions', 'value' => []]]]],
    'empty range' => [['all' => [['key' => 'forms_count', 'value' => []]]]],
    'negative range' => [['all' => [['key' => 'registered_days_ago', 'value' => ['min' => -1]]]]],
    'fractional range' => [['all' => [['key' => 'last_seen_days_ago', 'value' => ['max' => 1.5]]]]],
    'inverted range' => [['all' => [['key' => 'forms_count', 'value' => ['min' => 3, 'max' => 1]]]]],
    'ignored range bound' => [['all' => [['key' => 'forms_count', 'value' => ['min' => 0, 'ceiling' => 1]]]]],
    'partially invalid ids' => [['all' => [['key' => 'user_ids', 'value' => [1, 'invalid']]]]],
    'fractional id' => [['all' => [['key' => 'user_ids', 'value' => [1.5]]]]],
    'scalar id' => [['all' => [['key' => 'user_ids', 'value' => 1]]]],
]);

it('preserves explicit everyone and supported range boolean and id values without rewriting them', function () {
    $user = User::factory()->create([
        'created_at' => now()->subDays(10),
        'email_verified_at' => now(),
    ]);
    $filter = ['all' => [
        ['key' => 'user_ids', 'value' => [(string) $user->id]],
        ['key' => 'registered_days_ago', 'value' => ['min' => '7', 'max' => 30]],
        ['key' => 'forms_count', 'value' => ['min' => null, 'max' => '0']],
        ['key' => 'email_verified', 'value' => 'true'],
        ['key' => 'has_published_form', 'value' => false],
        ['key' => 'has_submissions', 'value' => 0],
        ['key' => 'is_admin', 'value' => 'false'],
        ['key' => 'plan', 'value' => ['free']],
        ['key' => 'subscription_status', 'value' => ['none']],
    ]];

    foreach ([['all' => []], $filter] as $index => $candidate) {
        $this->postJson(route('admin.backoffice.email-broadcasts.preview'), [
            'filter' => $candidate,
        ])->assertOk()->assertJsonPath('count', $index === 0 ? 2 : 1);

        $this->postJson(route('admin.backoffice.email-segments.store'), [
            'key' => 'valid.audience.'.$index,
            'name' => 'Valid audience',
            'filter' => $candidate,
        ])->assertCreated()->assertJsonPath('filter', $candidate);

        $this->postJson(route('admin.backoffice.email-broadcasts.store'), [
            'name' => 'Valid broadcast',
            'template_key' => $this->template->key,
            'audience_filter' => $candidate,
        ])->assertCreated()->assertJsonPath('audience_filter', $candidate);
    }
});

it('accepts every grantable tier even without configured Paddle products', function (string $tier) {
    foreach (BillingHelper::planFamilies() as $family) {
        config()->set('pricing.test.'.$family.'.product_id', null);
    }

    $user = User::factory()->create();
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => (string) Str::uuid(),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => BillingHelper::manualProductIdForTier($tier),
        'price_id' => 'manual',
        'status' => 'active',
        'quantity' => 1,
    ]);
    $filter = ['all' => [['key' => 'plan', 'value' => [$tier]]]];

    $this->postJson(route('admin.backoffice.email-broadcasts.preview'), [
        'filter' => $filter,
    ])->assertOk()->assertJsonPath('count', 1)->assertJsonPath('sample.0.id', $user->id);

    expect(app(EmailAudienceResolver::class)->catalog()['plan']['options'])->toContain($tier);
})->with(['lite', 'basic', 'pro', 'enterprise']);

it('never falls back to an ad hoc audience when the selected segment is missing or invalid', function () {
    $this->postJson(route('admin.backoffice.email-broadcasts.preview'), [
        'segment_uuid' => (string) Str::uuid(),
        'filter' => ['all' => []],
    ])->assertUnprocessable()->assertJsonValidationErrors('segment_uuid');

    $segment = EmailSegment::factory()->create(['filter' => ['all' => ['invalid']]]);
    $this->postJson(route('admin.backoffice.email-broadcasts.preview'), [
        'segment_uuid' => $segment->uuid,
    ])->assertUnprocessable()->assertJsonValidationErrors('filter');

    $this->postJson(route('admin.backoffice.email-broadcasts.store'), [
        'name' => 'Invalid saved audience',
        'template_key' => $this->template->key,
        'segment_uuid' => $segment->uuid,
    ])->assertUnprocessable()->assertJsonValidationErrors('segment_uuid');
});

it('returns audience errors from the shipped Hebrew catalogue with substituted values', function () {
    app()->setLocale('he');

    $this->postJson(route('admin.backoffice.email-broadcasts.preview'), [
        'filter' => ['all' => [['key' => 'user_ids', 'value' => [0]]]],
    ])->assertUnprocessable()->assertJsonPath(
        'errors.filter.0',
        'ערך לא תקין במסנן הקהל "user_ids" בכלל מספר 1. יש להזין רשימה של מזהי משתמשים כמספרים שלמים וחיוביים.',
    );
});

it('localizes audience validation messages and preserves their placeholder values', function () {
    app('translator')->setLoaded(['*' => ['*' => ['he' => [
        'An audience filter must contain an "all" list of clauses.' => 'נדרשת רשימת כללים.',
        'Unknown audience filters: :filters' => 'מסננים לא מוכרים: :filters',
        '(missing key)' => '(חסר מפתח)',
        'Audience clause :clause must contain only "key" and "value".' => 'כלל :clause חייב לכלול מפתח וערך בלבד.',
        'Use min and/or max non-negative integers, with min no greater than max.' => 'יש להזין טווח תקין.',
        'Invalid value for audience filter ":key" in clause :clause. :expected' => 'ערך לא תקין למסנן :key בכלל :clause. :expected',
    ]]]]);
    app()->setLocale('he');
    $resolver = app(EmailAudienceResolver::class);

    expect($resolver->validationErrors([]))->toBe(['נדרשת רשימת כללים.'])
        ->and($resolver->validationErrors(['all' => [['value' => true]]]))->toBe([
            'מסננים לא מוכרים: (חסר מפתח)',
            'כלל 1 חייב לכלול מפתח וערך בלבד.',
        ])
        ->and($resolver->validationErrors(['all' => [
            ['key' => 'forms_count', 'value' => ['min' => -1]],
        ]]))->toBe(['ערך לא תקין למסנן forms_count בכלל 1. יש להזין טווח תקין.']);
});
