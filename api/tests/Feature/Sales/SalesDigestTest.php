<?php

use App\Mail\SalesDigestMail;
use App\Models\AdminAuditLog;
use App\Models\Billing\ProGrantOffer;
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
