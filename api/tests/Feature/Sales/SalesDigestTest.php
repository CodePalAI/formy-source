<?php

use App\Mail\SalesDigestMail;
use App\Models\AdminAuditLog;
use App\Models\Billing\ProGrantOffer;
use App\Models\User;
use App\Models\Forms\FormSubmission;
use App\Service\Sales\SalesDigest;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/*
 * The founder's morning list: accounts that showed buying intent yesterday,
 * gathered from signals the product already records. Internal only.
 */

function digestAudit(string $action, array $attributes): AdminAuditLog
{
    return AdminAuditLog::forceCreate(array_merge([
        'category' => AdminAuditLog::categoryFor($action),
        'action' => $action,
        'meta' => [],
        'created_at' => now()->subHours(2),
        'updated_at' => now()->subHours(2),
    ], $attributes));
}

beforeEach(function () {
    Mail::fake();
    config(['formy.sales.recipient' => 'sales@formy.test']);
});

it('lists the accounts that showed buying intent and emails the sales mailbox', function () {
    $blockedOwner = $this->createUser(['name' => 'Gym Owner']);
    $form = $this->createForm($blockedOwner, $this->createUserWorkspace($blockedOwner), ['title' => 'הצהרת בריאות']);
    digestAudit('plan.signer_blocked', [
        'target_type' => 'User', 'target_id' => (string) $blockedOwner->id,
        'meta' => ['form_id' => $form->id],
    ]);

    $browser = $this->createUser(['name' => 'Pricing Browser']);
    digestAudit('pricing.viewed', ['actor_id' => $browser->id]);
    digestAudit('checkout.plan_selected', ['actor_id' => $browser->id, 'meta' => ['properties' => ['plan_family' => 'lite']]]);

    $payer = $this->createUserOnTier('lite');
    digestAudit('pricing.viewed', ['actor_id' => $payer->id]);

    $old = digestAudit('pricing.viewed', ['actor_id' => $this->createUser()->id]);
    $old->forceFill(['created_at' => now()->subDays(3)])->save();

    $this->artisan('formy:sales-digest')->assertSuccessful();

    Mail::assertSent(SalesDigestMail::class, function (SalesDigestMail $mail) use ($blockedOwner, $browser, $payer) {
        $blocked = collect($mail->digest['signer_blocked']);
        $interest = collect($mail->digest['checkout_interest']);

        return $mail->hasTo('sales@formy.test')
            && $blocked->pluck('id')->all() === [$blockedOwner->id]
            && $blocked->first()['forms'] === ['הצהרת בריאות']
            && $blocked->first()['walls'] === ['signatures']
            && $interest->pluck('id')->all() === [$browser->id]
            && $interest->first()['furthest'] === 'checkout.plan_selected'
            && $interest->first()['plan'] === 'lite'
            && ! $interest->pluck('id')->contains($payer->id);
    });
});

it('lists a full workspace that turned a respondent away beside the other walls', function () {
    $owner = $this->createUser(['name' => 'Studio Owner']);
    $workspace = $this->createUserWorkspace($owner);
    $uploads = $this->createForm($owner, $workspace, ['title' => 'טופס קליטה']);
    $signatures = $this->createForm($owner, $workspace, ['title' => 'טופס הסכמה']);
    digestAudit('plan.storage_blocked', [
        'target_type' => 'User', 'target_id' => (string) $owner->id,
        'meta' => ['form_id' => $uploads->id, 'workspace_id' => $workspace->id],
    ]);
    digestAudit('plan.signer_blocked', [
        'target_type' => 'User', 'target_id' => (string) $owner->id,
        'meta' => ['form_id' => $signatures->id],
    ]);

    $row = collect(app(SalesDigest::class)->collect(now()->subDay())['signer_blocked'])->firstWhere('id', $owner->id);

    expect($row['walls'])->toBe(['storage', 'signatures'])
        ->and($row['times'])->toBe(2)
        ->and($row['forms'])->toEqualCanonicalizing(['טופס קליטה', 'טופס הסכמה']);

    $html = (new SalesDigestMail([
        'since' => now()->subDay(),
        'signer_blocked' => [$row],
        'checkout_interest' => [], 'near_quota' => [], 'trials_started' => [], 'trials_ending' => [], 'signups' => [],
        'totals' => ['signups' => 0, 'responses' => 0, 'signed' => 0, 'new_subscriptions' => 0],
    ]))->render();

    expect($html)->toContain('אחסון מלא + חתימות', 'האחסון התמלא');
});

it('flags trials that end within three days and Free accounts close to their signed quota', function () {
    $trialUser = $this->createUser(['name' => 'Trial User']);
    ProGrantOffer::forceCreate([
        'user_id' => $trialUser->id,
        'source' => ProGrantOffer::SOURCE_TRIAL,
        'tier' => 'basic',
        'number_of_days' => 14,
        'token' => Str::random(40),
        'status' => ProGrantOffer::STATUS_ACCEPTED,
        'offer_expires_at' => now()->subDays(12),
        'accepted_at' => now()->subDays(12),
        'access_ends_at' => now()->addDays(2),
    ]);

    $busy = $this->createUser(['name' => 'Busy Clinic']);
    $form = $this->createForm($busy, $this->createUserWorkspace($busy));
    for ($i = 0; $i < 4; $i++) {
        FormSubmission::forceCreate(['form_id' => $form->id, 'status' => FormSubmission::STATUS_COMPLETED, 'is_signed' => true, 'data' => []]);
    }

    $digest = app(SalesDigest::class)->collect(now()->subDay());

    expect(collect($digest['trials_ending'])->pluck('id')->all())->toContain($trialUser->id)
        ->and(collect($digest['near_quota'])->firstWhere('id', $busy->id))->toMatchArray(['used' => 4, 'allowance' => 5, 'tier' => 'free']);
});

it('lists new signups with what they built', function () {
    $user = $this->createUser(['name' => 'New Signup']);
    $this->createForm($user, $this->createUserWorkspace($user), [
        'title' => 'הסכם התקשרות',
        'visibility' => 'public',
        'properties' => [['id' => 'sig', 'name' => 'חתימה', 'type' => 'signature']],
    ]);

    $row = collect(app(SalesDigest::class)->collect(now()->subDay())['signups'])->firstWhere('id', $user->id);

    expect($row)->toMatchArray(['form_count' => 1, 'published' => 1, 'signature' => true, 'forms' => ['הסכם התקשרות']]);
});

it('names a signup\'s source by its campaign tag, otherwise by the channel reports use', function () {
    $tagged = $this->createUser(['acquisition_channel' => 'referral', 'first_utm_source' => 'chatgpt.com']);
    $gemini = $this->createUser(['acquisition_channel' => 'organic', 'first_referrer_domain' => 'gemini.google.com']);
    $search = $this->createUser(['acquisition_channel' => 'organic', 'first_referrer_domain' => 'google.com']);

    $sources = collect(app(SalesDigest::class)->collect(now()->subDay())['signups'])->pluck('source', 'id');

    expect($sources[$tagged->id])->toBe('chatgpt.com')
        ->and($sources[$gemini->id])->toBe('ai_assistant')
        ->and($sources[$search->id])->toBe('organic');
});

it('stays quiet on a day with nothing to report', function () {
    $this->travelTo(now()->addDays(10));

    $this->artisan('formy:sales-digest')->assertSuccessful();

    Mail::assertNothingSent();
});

it('renders the digest in Hebrew with links to each account', function () {
    $user = $this->createUser(['name' => 'Gym Owner']);
    $digest = [
        'since' => now()->subDay(),
        'signer_blocked' => [['id' => $user->id, 'name' => 'Gym Owner', 'email' => $user->email, 'lookup_url' => 'https://formy.test/admin/lookup?user_id='.$user->id, 'forms' => ['הצהרת בריאות'], 'times' => 2]],
        'checkout_interest' => [], 'near_quota' => [], 'trials_started' => [], 'trials_ending' => [], 'signups' => [],
        'totals' => ['signups' => 3, 'responses' => 10, 'signed' => 4, 'new_subscriptions' => 0],
    ];

    $html = (new SalesDigestMail($digest))->render();

    expect($html)->toContain('פגעו בקיר של המסלול', 'Gym Owner', 'הצהרת בריאות', 'חתימות', '/admin/lookup?user_id='.$user->id);
});

it('does not let a signup plant links in the digest', function () {
    $user = $this->createUser(['name' => '[פרטים](https://evil.example/admin/lookup?user_id=8) ![x](https://evil.example/p.gif)']);
    $digest = app(SalesDigest::class)->collect(now()->subDay());

    $html = (new SalesDigestMail($digest))->render();

    expect($html)->not->toContain('href="https://evil.example')
        ->not->toContain('src="https://evil.example')
        ->toContain('/admin/lookup?user_id='.$user->id);
});

it('leaves the team\'s own accounts out of the leads', function () {
    $staff = $this->createUser(['name' => 'QA', 'email' => 'qa@formy.co.il']);
    $this->createForm($staff, $this->createUserWorkspace($staff), ['title' => 'בדיקה']);
    $customer = $this->createUser(['name' => 'Real Customer', 'email' => 'owner@clinic.co.il']);
    $this->createForm($customer, $this->createUserWorkspace($customer), ['title' => 'הצהרת בריאות']);

    $signups = collect(app(SalesDigest::class)->collect(now()->subDay())['signups'])->pluck('email');

    expect($signups)->toContain('owner@clinic.co.il')
        ->not->toContain('qa@formy.co.il');
});

it('lists every nonprofit and student still waiting for a discount decision', function () {
    $waiting = $this->createUser(['name' => 'עמותת אור', 'email' => 'office@or.org.il']);
    $request = \App\Models\Billing\DiscountEligibilityRequest::create([
        'user_id' => $waiting->id,
        'type' => 'nonprofit',
        'organization_name' => 'עמותת אור לילדים [קישור](https://evil.example)',
        'registration_number' => '580123456',
        'status' => 'pending',
    ]);
    // Days old: a request waiting since last week is still a sale waiting.
    \App\Models\Billing\DiscountEligibilityRequest::whereKey($request->id)->update(['created_at' => now()->subDays(5)]);
    $decided = $this->createUser(['email' => 'student@post.tau.ac.il']);
    \App\Models\Billing\DiscountEligibilityRequest::create([
        'user_id' => $decided->id,
        'type' => 'student',
        'organization_name' => 'אוניברסיטת תל אביב',
        'status' => 'approved',
        'decided_at' => now(),
    ]);

    $digest = app(SalesDigest::class)->collect(now()->subDay());

    expect($digest['discount_requests'])->toHaveCount(1)
        ->and($digest['discount_requests'][0]['email'])->toBe('office@or.org.il')
        ->and($digest['discount_requests'][0]['new'])->toBeFalse()
        ->and($digest['discount_requests'][0]['review_url'])->toEndWith('/admin/discount-requests?request='.$request->id)
        ->and(SalesDigest::isEmpty(['discount_requests' => $digest['discount_requests']]))->toBeFalse();

    $html = (new SalesDigestMail($digest))->render();

    expect($html)->toContain('ממתינות להחלטה', 'office@or.org.il', '/admin/discount-requests?request='.$request->id)
        ->not->toContain('href="https://evil.example');
});

function digestTrial(\App\Models\User $user, string $status, string $endsAt, ?string $acceptedAt = null): ProGrantOffer
{
    $ends = \Illuminate\Support\Carbon::parse($endsAt);

    return ProGrantOffer::forceCreate([
        'user_id' => $user->id,
        'source' => ProGrantOffer::SOURCE_TRIAL,
        'tier' => 'basic',
        'number_of_days' => 14,
        'token' => Str::random(40),
        'status' => $status,
        'offer_expires_at' => $acceptedAt ? \Illuminate\Support\Carbon::parse($acceptedAt) : $ends->copy()->subDays(14),
        'accepted_at' => $acceptedAt ? \Illuminate\Support\Carbon::parse($acceptedAt) : $ends->copy()->subDays(14),
        'access_ends_at' => $ends,
    ]);
}

function digestSubmissions(\App\Models\User $user, int $signed, int $unsigned = 0, ?string $at = null): void
{
    $form = test()->createForm($user, test()->createUserWorkspace($user));
    for ($i = 0; $i < $signed + $unsigned; $i++) {
        $submission = FormSubmission::forceCreate(['form_id' => $form->id, 'status' => FormSubmission::STATUS_COMPLETED, 'is_signed' => $i < $signed, 'data' => []]);
        if ($at !== null) {
            \Illuminate\Support\Facades\DB::table('form_submissions')->where('id', $submission->id)->update(['created_at' => \Illuminate\Support\Carbon::parse($at)]);
        }
    }
}

it('lists trials that just ended apart from the ones still running, with the days on each', function () {
    // 09:00 in Israel.
    $this->travelTo(\Illuminate\Support\Carbon::parse('2026-11-17 07:00:00', 'UTC'));

    $endedYesterday = $this->createUser(['name' => 'Yoav']);
    digestTrial($endedYesterday, ProGrantOffer::STATUS_ENDED, '2026-11-16 10:00:00');
    digestSubmissions($endedYesterday, 30, 0, '2026-11-10 12:00:00');
    // After the trial: not the trial's work.
    digestSubmissions($endedYesterday, 2);

    $endsToday = $this->createUser(['name' => 'Shani']);
    digestTrial($endsToday, ProGrantOffer::STATUS_ACCEPTED, '2026-11-17 15:00:00');

    $endsLater = $this->createUser(['name' => 'Later']);
    digestTrial($endsLater, ProGrantOffer::STATUS_ACCEPTED, '2026-11-19 12:00:00');

    $endedLongAgo = $this->createUser();
    digestTrial($endedLongAgo, ProGrantOffer::STATUS_ENDED, '2026-11-12 12:00:00');

    $converted = $this->createUserOnTier('lite');
    digestTrial($converted, ProGrantOffer::STATUS_ENDED, '2026-11-16 12:00:00');

    $digest = app(SalesDigest::class)->collect(now()->subDay());
    $ended = collect($digest['trials_ended'])->keyBy('id');
    $ending = collect($digest['trials_ending'])->keyBy('id');

    expect($ended->keys()->all())->toBe([$endedYesterday->id])
        ->and($ended[$endedYesterday->id])->toMatchArray(['days_ago' => 1, 'ends_at' => '2026-11-16', 'signed' => 30])
        ->and($ending->keys()->all())->toBe([$endsToday->id, $endsLater->id])
        ->and($ending[$endsToday->id])->toMatchArray(['days_left' => 0, 'ends_time' => '17:00'])
        ->and($ending[$endsLater->id])->toMatchArray(['days_left' => 2, 'ends_at' => '2026-11-19']);

    $html = (new SalesDigestMail($digest))->render();

    expect($html)->toContain('הניסיון נגמר ועדיין לא עברו למנוי', 'הסתיים אתמול (2026-11-16)', 'מסתיים היום ב-17:00', 'מסתיים בעוד 2 ימים')
        ->and(mb_strpos($html, 'הניסיון נגמר'))->toBeLessThan(mb_strpos($html, 'תקופת ניסיון מסתיימת בקרוב'));
});

it('puts the busiest account first in each section', function () {
    $quiet = $this->createUser(['name' => 'Quiet']);
    $responses = $this->createUser(['name' => 'Responses']);
    digestSubmissions($responses, 0, 5);
    $signed = $this->createUser(['name' => 'Signed']);
    digestSubmissions($signed, 2, 1);

    foreach ([$quiet, $responses, $signed] as $user) {
        digestAudit('pricing.viewed', ['actor_id' => $user->id]);
    }

    $digest = app(SalesDigest::class)->collect(now()->subDay());

    expect(collect($digest['checkout_interest'])->pluck('id')->all())->toBe([$signed->id, $responses->id, $quiet->id]);
});

it('lists an account once, in its hottest section, and says it started a trial after hitting the wall', function () {
    $user = $this->createUser(['name' => 'Nir']);
    $form = $this->createForm($user, $this->createUserWorkspace($user), ['title' => 'הסכם']);
    digestAudit('plan.signer_blocked', [
        'target_type' => 'User', 'target_id' => (string) $user->id,
        'meta' => ['form_id' => $form->id],
        'created_at' => now()->subHours(3),
    ]);
    digestAudit('pricing.viewed', ['actor_id' => $user->id]);
    $trial = digestTrial($user, ProGrantOffer::STATUS_ACCEPTED, now()->addDays(13)->toDateTimeString(), now()->subHour()->toDateTimeString());

    $browser = $this->createUser(['name' => 'Browser']);
    digestAudit('pricing.viewed', ['actor_id' => $browser->id]);

    $digest = app(SalesDigest::class)->collect(now()->subDay());

    $sections = collect(SalesDigest::SECTIONS)->filter(fn ($section) => collect($digest[$section])->pluck('id')->contains($user->id))->values()->all();
    expect($sections)->toBe(['signer_blocked']);

    $kinds = collect($digest['signer_blocked'][0]['also'])->pluck('kind')->all();
    expect($kinds)->toBe(['checkout_interest', 'trials_started', 'signups'])
        ->and(collect($digest['signer_blocked'][0]['also'])->firstWhere('kind', 'trials_started')['after_wall'])->toBeTrue();

    $mail = new SalesDigestMail($digest);
    $html = $mail->render();
    $ends = $trial->access_ends_at->copy()->setTimezone('Asia/Jerusalem')->toDateString();

    expect($html)->toContain("אחרי החסימה התחיל ניסיון basic עד {$ends}, לא להציע תשלום עכשיו", 'הכי רחוק בתשלום: דף המחירים', 'הרשמה חדשה')
        ->and(substr_count($html, '/admin/lookup?user_id='.$user->id))->toBe(1)
        // Nir and the browser: two warm leads, not three rows.
        ->and($mail->build()->subject)->toContain('2 חמים, 2 הרשמות');
});

it('notes a trial that started before the wall without telling the founder to hold off', function () {
    $user = $this->createUser();
    digestTrial($user, ProGrantOffer::STATUS_ACCEPTED, now()->addDays(13)->toDateTimeString(), now()->subHours(5)->toDateTimeString());
    digestAudit('plan.storage_blocked', ['target_type' => 'User', 'target_id' => (string) $user->id, 'created_at' => now()->subHour()]);

    $row = app(SalesDigest::class)->collect(now()->subDay())['signer_blocked'][0];

    expect(collect($row['also'])->firstWhere('kind', 'trials_started')['after_wall'])->toBeFalse();
});

it('flags a signup that looks like a second account of an older user', function () {
    $old = $this->createUser(['email' => 'iship2026@gmail.com']);
    $older = $this->createUser(['email' => 'dana@clinic.co.il']);
    $lookalikes = collect(['ishay2028@gmail.com', 'iship2026@yahoo.com', 'iship2090@gmail.com', 'abc1@gmail.com'])
        ->map(fn ($email) => $this->createUser(['email' => $email]));
    User::query()->whereIn('id', [$old->id, $older->id, ...$lookalikes->pluck('id')])->update(['created_at' => now()->subMonth()]);
    $this->createUser(['email' => 'abc2@gmail.com']);

    $duplicate = $this->createUser(['email' => 'iship2028@gmail.com']);
    $tagged = $this->createUser(['email' => 'dana+forms@clinic.co.il']);

    $digest = app(SalesDigest::class)->collect(now()->subDay());
    $flags = collect($digest['signups'])->pluck('duplicate_of', 'email');

    expect($flags['iship2028@gmail.com'])->toBe($old->id)
        ->and($flags['dana+forms@clinic.co.il'])->toBe($older->id)
        ->and($flags['abc2@gmail.com'])->toBeNull();

    expect((new SalesDigestMail($digest))->render())->toContain('חשבון כפול? דומה ל-#'.$old->id);
});
