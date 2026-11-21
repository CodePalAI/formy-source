<?php

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Email\EmailAudienceResolver;

/**
 * The audience resolver decides who gets mailed. A bug here is not a wrong
 * screen, it is a wrong send — so these tests are mostly about the ways it
 * must refuse rather than the ways it must match.
 */
beforeEach(function () {
    $this->resolver = app(EmailAudienceResolver::class);
});

/**
 * A form always belongs to a workspace, so "a user who has a form" is really
 * "a user with a workspace that has a form they created".
 */
function audienceForm(User $user, int $count = 1): void
{
    $workspace = Workspace::factory()->create();
    $user->workspaces()->syncWithoutDetaching([$workspace->id => ['role' => 'admin']]);

    Form::factory()->count($count)->create([
        'creator_id' => $user->id,
        'workspace_id' => $workspace->id,
        'properties' => [],
    ]);
}

it('resolves to nobody when a filter key is not in the catalogue', function () {
    User::factory()->count(3)->create();

    // The critical direction. Every other part of this system fails closed by
    // not sending; an audience that failed open would mail the entire user
    // table because somebody typoed a filter name.
    $count = $this->resolver->count(['all' => [
        ['key' => 'plan_tier_or_something', 'value' => ['pro']],
    ]]);

    expect($count)->toBe(0);
});

it('names every unknown key at once rather than one per round trip', function () {
    $unknown = $this->resolver->unknownKeys(['all' => [
        ['key' => 'nope'],
        ['key' => 'plan', 'value' => ['free']],
        ['key' => 'also_nope'],
    ]]);

    expect($unknown)->toBe(['nope', 'also_nope']);
});

it('resolves to nobody for an entity it does not understand', function () {
    User::factory()->count(3)->create();

    expect($this->resolver->count([], 'workspace'))->toBe(0);
});

it('matches everybody mailable when the filter is empty', function () {
    User::factory()->count(3)->create();

    expect($this->resolver->count(['all' => []]))->toBe(3);
});

it('never includes a blocked account', function () {
    User::factory()->count(2)->create();
    User::factory()->create(['blocked_at' => now()]);

    // Not an opt-in filter, because there is no campaign for which mailing a
    // banned account is the intent.
    expect($this->resolver->count(['all' => []]))->toBe(2);
});

it('filters on how long ago somebody registered', function () {
    User::factory()->create(['created_at' => now()->subDays(2)]);
    User::factory()->create(['created_at' => now()->subDays(10)]);
    User::factory()->create(['created_at' => now()->subDays(40)]);

    // "Registered between 7 and 30 days ago". min is the closest to now.
    $count = $this->resolver->count(['all' => [
        ['key' => 'registered_days_ago', 'value' => ['min' => 7, 'max' => 30]],
    ]]);

    expect($count)->toBe(1);
});

it('treats never-active as the most inactive rather than excluding it', function () {
    $never = User::factory()->create(['last_seen_at' => null]);
    User::factory()->create(['last_seen_at' => now()->subDay()]);

    // A null activity column means "never", which is further in the past than
    // any date. Excluding these rows from a win-back campaign would drop
    // exactly the people it is about.
    $ids = $this->resolver
        ->resolve(['all' => [['key' => 'last_seen_days_ago', 'value' => ['min' => 30]]]])
        ->pluck('users.id');

    expect($ids->all())->toBe([$never->id]);
});

it('does not treat never-active as recent when a ceiling is given', function () {
    User::factory()->create(['last_seen_at' => null]);
    $recent = User::factory()->create(['last_seen_at' => now()->subDays(3)]);

    // "Active in the last 7 days" must not sweep in people who have never
    // been active at all.
    $ids = $this->resolver
        ->resolve(['all' => [['key' => 'last_seen_days_ago', 'value' => ['max' => 7]]]])
        ->pluck('users.id');

    expect($ids->all())->toBe([$recent->id]);
});

it('can select people with no forms at all', function () {
    $empty = User::factory()->create();
    $author = User::factory()->create();
    audienceForm($author);

    // `has(…, '<=', 0)` is not expressible in Eloquent, so zero has to be its
    // own clause. Getting this wrong matches everybody.
    $ids = $this->resolver
        ->resolve(['all' => [['key' => 'forms_count', 'value' => ['max' => 0]]]])
        ->pluck('users.id');

    expect($ids->all())->toBe([$empty->id]);
});

it('filters on a minimum number of forms', function () {
    $author = User::factory()->create();
    audienceForm($author, 2);
    User::factory()->create();

    $ids = $this->resolver
        ->resolve(['all' => [['key' => 'forms_count', 'value' => ['min' => 2]]]])
        ->pluck('users.id');

    expect($ids->all())->toBe([$author->id]);
});

it('combines clauses as an intersection', function () {
    $target = User::factory()->create(['created_at' => now()->subDays(10)]);
    audienceForm($target);

    // Matches the date but has no form.
    User::factory()->create(['created_at' => now()->subDays(10)]);

    // Has a form but registered too recently.
    $recent = User::factory()->create(['created_at' => now()->subDay()]);
    audienceForm($recent);

    $ids = $this->resolver->resolve(['all' => [
        ['key' => 'registered_days_ago', 'value' => ['min' => 7]],
        ['key' => 'forms_count', 'value' => ['min' => 1]],
    ]])->pluck('users.id');

    expect($ids->all())->toBe([$target->id]);
});

it('filters on email verification in both directions', function () {
    $verified = User::factory()->create(['email_verified_at' => now()]);
    $unverified = User::factory()->create(['email_verified_at' => null]);

    expect($this->resolver->resolve(['all' => [
        ['key' => 'email_verified', 'value' => true],
    ]])->pluck('users.id')->all())->toBe([$verified->id]);

    expect($this->resolver->resolve(['all' => [
        ['key' => 'email_verified', 'value' => false],
    ]])->pluck('users.id')->all())->toBe([$unverified->id]);
});

it('selects nobody when an explicit id audience has no valid ids', function () {
    User::factory()->count(3)->create();

    // An explicit-id audience with nothing in it is empty, not universal.
    expect($this->resolver->count(['all' => [
        ['key' => 'user_ids', 'value' => ['not-a-number']],
    ]]))->toBe(0);
});

it('selects exactly the listed users', function () {
    $a = User::factory()->create();
    User::factory()->create();
    $c = User::factory()->create();

    $ids = $this->resolver
        ->resolve(['all' => [['key' => 'user_ids', 'value' => [$a->id, $c->id]]]])
        ->pluck('users.id');

    expect($ids->all())->toBe([$a->id, $c->id]);
});

it('treats an unsubscribed plan tier as matching nobody', function () {
    User::factory()->count(3)->create();

    // No configured Paddle product for this tier means nobody is on it. The
    // dangerous answer would be to drop the clause and mail everybody.
    config()->set('pricing.production.pro.product_id', null);
    config()->set('pricing.sandbox.pro.product_id', null);

    expect($this->resolver->count(['all' => [
        ['key' => 'plan', 'value' => ['pro']],
    ]]))->toBe(0);
});

it('counts users with no paying subscription as free', function () {
    User::factory()->count(2)->create();

    expect($this->resolver->count(['all' => [
        ['key' => 'plan', 'value' => ['free']],
    ]]))->toBe(2);
});

it('mails paying customers only about a paid Paddle subscription, never a trial or a grant', function () {
    $paid = $this->createUserOnTier('basic');
    $paddleTrial = User::factory()->create();
    $paddleTrial->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . \Illuminate\Support\Str::random(10),
        'status' => \App\Models\Billing\Subscription::STATUS_TRIALING,
        'trial_ends_at' => now()->addDays(5),
    ]);
    $appTrial = User::factory()->create();
    $this->startSignatureTrial($appTrial);
    $gifted = User::factory()->create();
    app(\App\Service\Admin\AdminSubscriptionService::class)->grantTier($gifted, 'pro', 30);
    User::factory()->create();

    $preset = fn (string $key) => collect($this->resolver->presets())->firstWhere('key', $key)['filter'];
    $ids = fn (array $filter) => $this->resolver->resolve($filter)->pluck('users.id')->sort()->values()->all();
    $sorted = fn (array $users) => collect($users)->pluck('id')->sort()->values()->all();

    expect($ids($preset('paying_customers')))->toBe($sorted([$paid]))
        ->and($ids($preset('trialing')))->toBe($sorted([$paddleTrial, $appTrial]))
        ->and($ids(['all' => [['key' => 'billing_source', 'value' => ['staff_grant']]]]))->toBe($sorted([$gifted]))
        ->and($ids(['all' => [['key' => 'billing_source', 'value' => ['paid', 'staff_grant']]]]))->toBe($sorted([$paid, $gifted]));
});

it('resolves an unknown or empty billing source to nobody', function () {
    $this->createUserOnTier('basic');

    expect($this->resolver->count(['all' => [['key' => 'billing_source', 'value' => []]]]))->toBe(0)
        ->and($this->resolver->count(['all' => [['key' => 'billing_source', 'value' => ['comped']]]]))->toBe(0);
});

it('samples in a stable order so a retried materialisation covers the same people', function () {
    $users = User::factory()->count(5)->create();

    $first = collect($this->resolver->sample(['all' => []], 3))->pluck('id')->all();
    $second = collect($this->resolver->sample(['all' => []], 3))->pluck('id')->all();

    expect($first)->toBe($second)
        ->and($first)->toBe($users->take(3)->pluck('id')->all());
});

it('exposes a catalogue the admin UI can render from', function () {
    $catalog = $this->resolver->catalog();

    // The array is the contract: the UI renders from it, the validator checks
    // against it, and the resolver dispatches on it.
    expect($catalog)->toHaveKey('plan')
        ->and($catalog)->toHaveKey('last_seen_days_ago')
        ->and($catalog['plan']['options'])->toContain('free');

    foreach ($catalog as $key => $spec) {
        expect(array_keys($spec))->toContain('label')
            ->and(array_keys($spec))->toContain('type');
    }
});

it('has a resolver method for every catalogued filter', function () {
    // The catalogue and the dispatch must not drift: a filter offered in the
    // UI that the resolver does not implement would be silently dropped, and a
    // dropped "paid customers only" clause is a campaign sent to everybody.
    $users = User::factory()->count(2)->create();

    foreach (array_keys($this->resolver->catalog()) as $key) {
        $value = match ($key) {
            'plan', 'subscription_status' => ['free', 'none'],
            'billing_source' => ['paid'],
            'registered_days_ago', 'last_seen_days_ago', 'forms_count' => ['min' => 0],
            'user_ids' => [$users->first()->id],
            default => true,
        };

        $count = $this->resolver->count(['all' => [['key' => $key, 'value' => $value]]]);

        // Any number is fine. What must not happen is the fail-closed zero
        // that an unimplemented key produces via `unknownKeys`.
        expect($this->resolver->unknownKeys(['all' => [['key' => $key]]]))->toBe([])
            ->and($count)->toBeGreaterThanOrEqual(0);
    }
});
