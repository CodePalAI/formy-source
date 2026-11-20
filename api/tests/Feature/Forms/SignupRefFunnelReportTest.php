<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\User;
use App\Service\Forms\CreatorActivationReport;
use App\Service\Forms\SignupRefFunnelReport;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Str;
use Laravel\Paddle\Transaction;

beforeEach(function () {
    $this->travelTo(CarbonImmutable::parse('2026-09-09T12:00:00Z'));
});

function signupFunnelUser(?string $ref, string $created = '2026-08-01 00:00:00'): User
{
    return User::factory()->create([
        'email' => Str::uuid().'@business-fixture.invalid', 'created_at' => $created, 'signup_ref' => $ref,
    ]);
}

/** A form created at signup; published an hour later unless $published is false. */
function signupFunnelForm(User $user, bool $published = true): Form
{
    $signup = CarbonImmutable::instance($user->created_at);
    $form = test()->createForm($user, test()->createUserWorkspace($user), ['visibility' => 'draft', 'created_at' => $signup]);
    $form->forceFill([
        'publication_observed_at' => $published ? $signup->addHour() : null,
        'published_at' => $published ? $signup->addHour() : null,
    ])->saveQuietly();

    return $form;
}

function signupFunnelActivate(User $user, string $completed): Form
{
    $form = signupFunnelForm($user);
    $form->submissions()->make(['status' => FormSubmission::STATUS_COMPLETED, 'data' => []])
        ->forceFill(['created_at' => $completed, 'completed_at' => $completed])->saveQuietly();

    return $form;
}

function signupFunnelSign(Form $form, string $completed, string $signer = 'recipient@external-fixture.invalid'): void
{
    $at = CarbonImmutable::parse($completed);
    $submission = $form->submissions()->make([
        'data' => [], 'status' => FormSubmission::STATUS_COMPLETED, 'is_signed' => true, 'revision' => 1,
        'routing_status' => FormSubmission::ROUTING_COMPLETED, 'routing_completed_at' => $at,
    ]);
    $submission->forceFill(['created_at' => $at->subHour(), 'completed_at' => $at->subHour()])->saveQuietly();
    FormSubmissionParticipant::create([
        'form_submission_id' => $submission->id, 'revision' => 1, 'routing_order' => 1, 'action' => 'sign',
        'status' => 'completed', 'completed_at' => $at, 'signature' => 'synthetic',
        'email' => $signer, 'name' => 'Synthetic recipient',
    ]);
}

function signupFunnelPay(User $user, string $billed, string $total = '11800'): void
{
    Transaction::query()->create([
        'billable_type' => $user->getMorphClass(), 'billable_id' => $user->getKey(),
        'paddle_id' => 'txn_'.Str::lower(Str::random(26)), 'status' => 'completed',
        'total' => $total, 'tax' => '0', 'currency' => 'ILS', 'billed_at' => $billed, 'created_at' => $billed,
    ]);
}

function signupFunnelRange(?string $prefix = null): array
{
    return app(SignupRefFunnelReport::class)->range(
        CarbonImmutable::parse('2026-08-01T00:00:00Z'),
        CarbonImmutable::parse('2026-09-09T12:00:00Z'),
        CarbonImmutable::parse('2026-09-09T12:00:00Z'),
        $prefix,
    );
}

function signupFunnelRow(array $window, string $ref): array
{
    return collect($window['rows'])->firstWhere('signup_ref', $ref) ?? throw new RuntimeException("No {$ref} row");
}

/**
 * Seven accounts in the range, one outside it:
 * - home_hero A activates on day 2, gets an external signature on day 4 and pays on day 19;
 * - home_hero B never publishes, is signed only by its owner and a workspace member, and its one payment is a refund;
 * - home_start_price_quote signed up four days before as-of, so D7 and D30 are immature;
 * - pricing_hero never activates (unpublished form) but is signed on day 9, after its D7 cutoff;
 * - unknown (pre-capture), none and other_recorded accounts do nothing.
 */
function signupFunnelFixture(): void
{
    $a = signupFunnelUser('home_hero');
    signupFunnelSign(signupFunnelActivate($a, '2026-08-02 00:00:00'), '2026-08-05 00:00:00');
    signupFunnelPay($a, '2026-08-20 00:00:00');

    $b = signupFunnelUser('home_hero');
    $form = signupFunnelForm($b, published: false);
    signupFunnelSign($form, '2026-08-04 00:00:00', strtoupper($b->email));
    $member = User::factory()->create(['email' => 'member@business-fixture.invalid']);
    $form->workspace->users()->attach($member->id, ['role' => 'user']);
    signupFunnelSign($form, '2026-08-04 00:00:00', ' Member@business-fixture.invalid ');
    signupFunnelPay($b, '2026-08-06 00:00:00', '-11800');

    $c = signupFunnelUser('home_start_price_quote', '2026-09-05 12:00:00');
    signupFunnelActivate($c, '2026-09-06 00:00:00');

    $d = signupFunnelUser('pricing_hero');
    signupFunnelSign(signupFunnelForm($d, published: false), '2026-08-10 00:00:00');

    signupFunnelUser(null);
    signupFunnelUser('none');
    signupFunnelUser('other_recorded');
    signupFunnelPay(signupFunnelUser('home_hero', '2026-07-31 23:59:59'), '2026-08-02 00:00:00');
}

it('reports each ref from signup through activation, signed document and payment', function () {
    signupFunnelFixture();
    $window = signupFunnelRange()['window'];

    expect($window)->toMatchArray([
        'signup_from' => '2026-08-01T00:00:00+00:00', 'signup_to_exclusive' => '2026-09-09T12:00:00+00:00',
        'observed_at' => '2026-09-09T12:00:00+00:00', 'cohort_accounts' => 7, 'unknown_ref_accounts' => 1,
        'matched_accounts' => 7,
    ])->and(array_column($window['rows'], 'signup_ref'))->toBe([
        'home_hero', 'home_start_price_quote', 'none', 'other_recorded', 'pricing_hero', 'unknown',
    ]);

    $hero = signupFunnelRow($window, 'home_hero');
    expect($hero['signups'])->toBe(2)
        ->and($hero['as_of'])->toMatchArray(['eligible_accounts' => 2, 'immature_accounts' => 0, 'small_sample' => true])
        ->and($hero['as_of']['activated'])->toBe([
            'status' => 'observed_lower_bound', 'reason' => null, 'count' => 1, 'rate' => 0.5,
            'interval' => ['low' => 0.0945, 'high' => 0.9055],
        ])
        ->and($hero['as_of']['signed_document']['count'])->toBe(1)
        ->and($hero['as_of']['paid']['count'])->toBe(1)
        ->and($hero['d7']['activated']['count'])->toBe(1)
        ->and($hero['d7']['signed_document']['count'])->toBe(1)
        ->and($hero['d7']['paid'])->toBe([
            'status' => 'unavailable', 'reason' => 'capture_time_not_recorded', 'count' => null, 'rate' => null, 'interval' => null,
        ])
        ->and($hero['d30']['paid']['status'])->toBe('unavailable');

    $immature = signupFunnelRow($window, 'home_start_price_quote');
    expect($immature['as_of']['activated']['count'])->toBe(1)
        ->and($immature['d7'])->toMatchArray(['eligible_accounts' => 0, 'immature_accounts' => 1])
        ->and($immature['d7']['activated'])->toMatchArray(['status' => 'no_eligible_accounts', 'rate' => null]);

    $pricing = signupFunnelRow($window, 'pricing_hero');
    expect($pricing['as_of']['activated']['count'])->toBe(0)
        ->and($pricing['as_of']['signed_document']['count'])->toBe(1)
        ->and($pricing['d7']['signed_document']['count'])->toBe(0)
        ->and($pricing['d30']['signed_document']['count'])->toBe(1)
        ->and(signupFunnelRow($window, 'unknown')['signups'])->toBe(1);

    expect($window['totals']['signups'])->toBe(7)
        ->and($window['totals']['as_of']['activated'])->toMatchArray(['count' => 2, 'rate' => 0.2857])
        ->and($window['totals']['as_of']['signed_document'])->toMatchArray(['count' => 2, 'rate' => 0.2857])
        ->and($window['totals']['as_of']['paid'])->toMatchArray(['count' => 1, 'rate' => 0.1429])
        ->and($window['totals']['d7']['eligible_accounts'])->toBe(6)
        ->and($window['totals']['d7']['immature_accounts'])->toBe(1);
});

it('keeps the activation cohort and rollup consistent with the funnel', function () {
    signupFunnelFixture();
    $activation = app(CreatorActivationReport::class)->report(
        CarbonImmutable::parse('2026-08-01T00:00:00Z'),
        CarbonImmutable::parse('2026-09-09T12:00:00Z'),
        CarbonImmutable::parse('2026-09-09T12:00:00Z'),
    );
    $refs = collect($activation['signup_refs'])->keyBy('signup_ref');

    expect($refs->keys()->all())->toBe(['home_hero', 'home_start_price_quote', 'none', 'other_recorded', 'pricing_hero', 'unknown'])
        ->and($refs->sum('cohort_accounts'))->toBe($activation['totals']['cohort_accounts'])
        ->and($refs['home_hero']['d7']['activation'])->toBe([
            'status' => 'observed_lower_bound', 'numerator' => 1, 'denominator' => 2, 'rate' => 0.5,
        ])
        ->and($activation['totals']['cohort_accounts'])->toBe(signupFunnelRange()['window']['cohort_accounts']);
});

it('filters by canonical ref prefix without letting special labels match', function (?string $prefix, array $refs, int $matched) {
    signupFunnelFixture();
    $report = signupFunnelRange($prefix);
    expect(array_column($report['window']['rows'], 'signup_ref'))->toBe($refs)
        ->and($report['window']['matched_accounts'])->toBe($matched)
        ->and($report['window']['totals']['signups'])->toBe($matched)
        ->and($report['window']['cohort_accounts'])->toBe(7)
        ->and($report['window']['unknown_ref_accounts'])->toBe(1);
})->with([
    'homepage' => ['home_', ['home_hero', 'home_start_price_quote'], 3],
    'uppercase and hyphen' => ['Home-Start', ['home_start_price_quote'], 1],
    'pricing' => ['pricing_', ['pricing_hero'], 1],
    'none is not a prefix match' => ['no', [], 0],
    'unknown is not a prefix match' => ['unk', [], 0],
    'other_recorded is not a prefix match' => ['other', [], 0],
]);

it('rejects prefixes outside the ref alphabet', function (string $prefix) {
    expect(fn () => signupFunnelRange($prefix))->toThrow(InvalidArgumentException::class);
})->with(['home hero', '_home', '1home', 'home%', str_repeat('a', 97)]);

it('compares equal windows observed with the same follow-up lag', function () {
    $early = signupFunnelUser('home_hero', '2026-08-14 00:00:00');
    signupFunnelActivate($early, '2026-08-15 00:00:00');
    $late = signupFunnelUser('home_hero', '2026-08-14 00:00:00');
    signupFunnelActivate($late, '2026-09-05 00:00:00');
    signupFunnelActivate(signupFunnelUser('home_hero', '2026-08-21 00:00:00'), '2026-08-22 00:00:00');
    signupFunnelUser('home_hero', '2026-08-21 00:00:00');
    signupFunnelUser('pricing_hero', '2026-08-22 00:00:00');
    signupFunnelUser('home_hero', '2026-08-12 23:59:59');
    signupFunnelUser('home_hero', '2026-08-27 00:00:00');

    $report = app(SignupRefFunnelReport::class)->compare(
        CarbonImmutable::parse('2026-08-20T00:00:00Z'), 7, CarbonImmutable::parse('2026-09-09T12:00:00Z'), 'home_',
    );

    expect($report)->toMatchArray([
        'mode' => 'compare', 'ref_prefix' => 'home_', 'window_days' => 7, 'window_seconds' => 7 * 86400,
        'window_clipped' => false, 'follow_up_seconds' => 13 * 86400 + 12 * 3600,
    ])->and($report['before'])->toMatchArray([
        'signup_from' => '2026-08-13T00:00:00+00:00', 'signup_to_exclusive' => '2026-08-20T00:00:00+00:00',
        'observed_at' => '2026-09-02T12:00:00+00:00', 'matched_accounts' => 2,
    ])->and($report['after'])->toMatchArray([
        'signup_from' => '2026-08-20T00:00:00+00:00', 'signup_to_exclusive' => '2026-08-27T00:00:00+00:00',
        'observed_at' => '2026-09-09T12:00:00+00:00', 'cohort_accounts' => 3, 'matched_accounts' => 2,
    ]);

    // The late activation happened after the before window's observation time.
    $before = signupFunnelRow($report['before'], 'home_hero');
    expect($before['as_of']['activated']['count'])->toBe(1)
        ->and($before['d7']['eligible_accounts'])->toBe(2)
        ->and($before['d30']['eligible_accounts'])->toBe(0);

    $row = collect($report['comparison']['rows'])->firstWhere('signup_ref', 'home_hero');
    expect($row['before']['signups'])->toBe(2)->and($row['after']['signups'])->toBe(2)
        ->and($row['delta']['signups'])->toBe(0)
        ->and($row['delta']['signups_change'])->toBe(0.0)
        ->and($row['delta']['as_of']['activated'])->toBe(['rate_delta' => 0.0, 'comparable' => false])
        ->and($row['delta']['d30']['activated'])->toBe(['rate_delta' => null, 'comparable' => false])
        ->and($report['comparison']['totals']['signups'])->toBe(0);
});

it('keeps refs seen in only one window with an empty side and no invented rate', function () {
    signupFunnelUser('home_new_cta', '2026-08-21 00:00:00');
    $report = app(SignupRefFunnelReport::class)->compare(
        CarbonImmutable::parse('2026-08-20T00:00:00Z'), 7, CarbonImmutable::parse('2026-09-09T12:00:00Z'),
    );
    $row = collect($report['comparison']['rows'])->firstWhere('signup_ref', 'home_new_cta');
    expect($row['before']['signups'])->toBe(0)
        ->and($row['before']['as_of']['activated']['status'])->toBe('no_eligible_accounts')
        ->and($row['delta']['signups'])->toBe(1)
        ->and($row['delta']['signups_change'])->toBeNull()
        ->and($row['delta']['as_of']['activated'])->toBe(['rate_delta' => null, 'comparable' => false]);
});

it('clips the after window at as-of and shortens the before window to match', function () {
    $report = app(SignupRefFunnelReport::class)->compare(
        CarbonImmutable::parse('2026-09-05T12:00:00Z'), 7, CarbonImmutable::parse('2026-09-09T12:00:00Z'),
    );
    expect($report)->toMatchArray(['window_seconds' => 4 * 86400, 'window_clipped' => true, 'follow_up_seconds' => 0])
        ->and($report['before'])->toMatchArray([
            'signup_from' => '2026-09-01T12:00:00+00:00', 'signup_to_exclusive' => '2026-09-05T12:00:00+00:00',
            'observed_at' => '2026-09-05T12:00:00+00:00',
        ])
        ->and($report['after']['signup_to_exclusive'])->toBe('2026-09-09T12:00:00+00:00');
    expect(fn () => app(SignupRefFunnelReport::class)->compare(
        CarbonImmutable::parse('2026-09-09T12:00:00Z'), 7, CarbonImmutable::parse('2026-09-09T12:00:00Z'),
    ))->toThrow(InvalidArgumentException::class)
        ->and(fn () => app(SignupRefFunnelReport::class)->compare(
            CarbonImmutable::parse('2026-08-20T00:00:00Z'), 94, CarbonImmutable::parse('2026-09-09T12:00:00Z'),
        ))->toThrow(InvalidArgumentException::class);
});

it('marks a delta comparable only once both windows reach the small-sample threshold', function () {
    $before = [];
    foreach (range(1, SignupRefFunnelReport::SMALL_SAMPLE_THRESHOLD) as $i) {
        $before[] = signupFunnelUser('home_hero', '2026-08-15 00:00:00');
        $after = signupFunnelUser('home_hero', '2026-08-22 00:00:00');
        if ($i <= 3) {
            signupFunnelActivate($after, '2026-08-23 00:00:00');
        }
    }
    $report = app(SignupRefFunnelReport::class)->compare(
        CarbonImmutable::parse('2026-08-20T00:00:00Z'), 7, CarbonImmutable::parse('2026-09-09T12:00:00Z'),
    );
    $row = $report['comparison']['rows'][0];
    expect($row['signup_ref'])->toBe('home_hero')
        ->and($row['before']['as_of']['small_sample'])->toBeFalse()
        ->and($row['after']['as_of']['activated'])->toMatchArray(['count' => 3, 'rate' => 0.1])
        ->and($row['delta']['as_of']['activated'])->toBe(['rate_delta' => 0.1, 'comparable' => true])
        ->and($row['delta']['d7']['activated'])->toBe(['rate_delta' => 0.1, 'comparable' => true])
        ->and($row['delta']['as_of']['paid'])->toBe(['rate_delta' => 0.0, 'comparable' => true])
        ->and($row['delta']['d7']['paid'])->toBe(['rate_delta' => null, 'comparable' => false]);

    $before[0]->forceFill(['created_at' => '2026-08-01 00:00:00'])->saveQuietly();
    $row = app(SignupRefFunnelReport::class)->compare(
        CarbonImmutable::parse('2026-08-20T00:00:00Z'), 7, CarbonImmutable::parse('2026-09-09T12:00:00Z'),
    )['comparison']['rows'][0];
    expect($row['before']['as_of']['small_sample'])->toBeTrue()
        ->and($row['delta']['as_of']['activated'])->toBe(['rate_delta' => 0.1, 'comparable' => false]);
});

it('serves the funnel to admins only, uncached and strictly validated', function () {
    signupFunnelFixture();
    $range = [
        'mode' => 'range', 'from' => '2026-08-01T00:00:00Z', 'to' => '2026-09-09T12:00:00Z',
        'as_of' => '2026-09-09T12:00:00Z', 'ref_prefix' => 'home_',
    ];
    $compare = ['mode' => 'compare', 'split_at' => '2026-08-20T00:00:00Z', 'window_days' => 7, 'as_of' => '2026-09-09T12:00:00Z'];
    $url = fn (array $query) => '/admin/analytics/signup-refs?'.http_build_query($query);
    $this->getJson($url($range))->assertUnauthorized();
    $this->actingAs(signupFunnelUser('home_hero', '2026-07-01 00:00:00'))->getJson($url($range))->assertForbidden();

    $admin = signupFunnelUser(null, '2026-07-01 00:00:00');
    config(['opnform.admin_emails' => [$admin->email]]);
    $response = $this->actingAs($admin)->getJson($url($range))->assertSuccessful()
        ->assertJsonPath('contract', SignupRefFunnelReport::CONTRACT)
        ->assertJsonPath('ref_prefix', 'home_')
        ->assertJsonPath('window.matched_accounts', 3)
        ->assertJsonPath('window.rows.0.signup_ref', 'home_hero');
    expect($response->headers->get('Cache-Control'))->toContain('no-store')->toContain('private');
    $this->getJson($url($compare))->assertSuccessful()
        ->assertJsonPath('mode', 'compare')
        ->assertJsonPath('before.signup_from', '2026-08-13T00:00:00+00:00');

    $this->getJson('/admin/analytics/signup-refs')->assertUnprocessable()->assertJsonValidationErrors(['mode', 'as_of']);
    foreach ([
        [array_replace($range, ['split_at' => '2026-08-20T00:00:00Z']), 'split_at'],
        [array_replace($range, ['window_days' => 7]), 'window_days'],
        [array_diff_key($range, ['to' => true]), 'to'],
        [array_replace($compare, ['from' => '2026-08-01T00:00:00Z']), 'from'],
        [array_diff_key($compare, ['window_days' => true]), 'window_days'],
        [array_replace($compare, ['window_days' => 94]), 'window_days'],
        [array_replace($compare, ['window_days' => 'seven']), 'window_days'],
        [array_replace($compare, ['split_at' => '2026-02-30T00:00:00Z']), 'split_at'],
        [array_replace($compare, ['split_at' => '2026-09-10T00:00:00Z']), 'split_at'],
        [array_replace($compare, ['as_of' => '2026-09-10T00:00:00Z']), 'split_at'],
        [array_replace($range, ['ref_prefix' => 'home hero']), 'ref_prefix'],
        [array_replace($range, ['mode' => 'cohort']), 'mode'],
        [array_replace($range, ['from' => '2026-05-01T00:00:00Z']), 'from'],
    ] as [$query, $field]) {
        $this->getJson($url($query))->assertUnprocessable()->assertJsonValidationErrors($field);
    }
});

it('prints the ref funnel from the activation command', function () {
    signupFunnelFixture();
    $this->artisan('formy:creator-activation', [
        '--from' => '2026-08-01T00:00:00Z', '--to' => '2026-09-09T12:00:00Z', '--as-of' => '2026-09-09T12:00:00Z',
    ])->expectsOutputToContain('"signup_refs": [')->assertSuccessful();
    expect(Artisan::call('formy:creator-activation', [
        '--by-signup-ref' => true, '--ref-prefix' => 'home_',
        '--from' => '2026-08-01T00:00:00Z', '--to' => '2026-09-09T12:00:00Z', '--as-of' => '2026-09-09T12:00:00Z',
    ]))->toBe(0);
    $printed = json_decode(Artisan::output(), true, flags: JSON_THROW_ON_ERROR);
    expect($printed)->toMatchArray(['contract' => SignupRefFunnelReport::CONTRACT, 'mode' => 'range', 'ref_prefix' => 'home_'])
        ->and($printed['window']['matched_accounts'])->toBe(3)
        ->and($printed['window'])->toEqual(signupFunnelRange('home_')['window']);
    $this->artisan('formy:creator-activation', [
        '--by-signup-ref' => true, '--compare-at' => '2026-08-20T00:00:00Z', '--window-days' => '7',
        '--as-of' => '2026-09-09T12:00:00Z',
    ])->expectsOutputToContain('"mode": "compare"')->assertSuccessful();

    foreach ([
        ['--ref-prefix' => 'home_'],
        ['--by-signup-ref' => true, '--window-days' => '7'],
        ['--by-signup-ref' => true, '--compare-at' => '2026-08-20T00:00:00Z', '--window-days' => '7', '--from' => '2026-08-01T00:00:00Z'],
        ['--by-signup-ref' => true, '--compare-at' => '2026-08-20T00:00:00Z', '--window-days' => 'seven'],
        ['--by-signup-ref' => true, '--ref-prefix' => 'home hero', '--from' => '2026-08-01T00:00:00Z', '--to' => '2026-09-09T12:00:00Z'],
    ] as $options) {
        $this->artisan('formy:creator-activation', $options + ['--as-of' => '2026-09-09T12:00:00Z'])->assertExitCode(2);
    }
});
