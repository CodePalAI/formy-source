<?php

use App\Mail\DiscountRequestApprovedEmail;
use App\Mail\DiscountRequestRejectedEmail;
use App\Models\AdminAuditLog;
use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/*
 * The moderators' side of the nonprofit / student discount: the queue, the
 * decision, and the audited link to the proof.
 */

beforeEach(function () {
    Http::preventStrayRequests();
    Storage::fake();
    Mail::fake();
    Config::set('pricing.discount_id', 'dsc_nonprofit_student_50');
    Config::set('opnform.moderator_emails', ['mod@example.com']);
});

function reviewModerator(): User
{
    return User::factory()->create(['email' => 'mod@example.com']);
}

function pendingDiscountRequest(?User $user = null, array $attributes = []): DiscountEligibilityRequest
{
    $user ??= User::factory()->create();
    $path = 'discount-proofs/' . $user->id . '/' . Str::uuid() . '/proof.pdf';
    Storage::put($path, "%PDF-1.4\n%%EOF");

    return DiscountEligibilityRequest::create(array_merge([
        'user_id' => $user->id,
        'type' => 'nonprofit',
        'organization_name' => 'עמותת אור לילדים',
        'registration_number' => '580123456',
        'status' => DiscountEligibilityRequest::STATUS_PENDING,
        'proof_path' => $path,
        'proof_name' => 'אישור.pdf',
        'proof_mime' => 'application/pdf',
        'proof_size' => 14,
        'proof_sha256' => hash('sha256', $path),
        'plan_family' => 'basic',
        'plan_interval' => 'yearly',
    ], $attributes));
}

function paddleSubscriptionFor(User $user, string $status = 'active')
{
    return $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::lower(Str::random(26)),
        'status' => $status,
        'trial_ends_at' => $status === 'trialing' ? now()->addDays(10) : null,
    ]);
}

it('lists the pending queue oldest first, with what a reviewer needs to decide', function () {
    $moderator = reviewModerator();
    $older = pendingDiscountRequest();
    $this->travel(1)->hours();
    $newer = pendingDiscountRequest();
    paddleSubscriptionFor($newer->user, 'trialing');
    // The same registration number from another account, already approved.
    $twin = pendingDiscountRequest(attributes: ['status' => DiscountEligibilityRequest::STATUS_APPROVED, 'decided_at' => now()]);

    $response = $this->actingAs($moderator)
        ->getJson(route('moderator.discount-requests.index'))
        ->assertOk()
        ->assertJsonPath('counts.pending', 2)
        ->assertJsonPath('meta.total', 2)
        ->assertJsonPath('data.0.id', $older->id)
        ->assertJsonPath('data.1.id', $newer->id)
        ->assertJsonPath('data.0.subscription.state', 'none')
        ->assertJsonPath('data.1.subscription.state', 'trialing')
        ->assertJsonPath('data.0.proof.available', true)
        ->assertJsonPath('data.0.user.email', $older->user->email);

    $duplicates = collect($response->json('data.0.duplicates.registration_number'))->pluck('user_id')->all();
    expect($duplicates)->toContain($twin->user_id, $newer->user_id);
    // A list never carries a way to the file itself.
    expect(json_encode($response->json()))->not->toContain('discount-proofs/');
});

it('filters the queue by status and user', function () {
    $moderator = reviewModerator();
    $approved = pendingDiscountRequest(attributes: ['status' => 'approved', 'decided_at' => now()]);
    pendingDiscountRequest();

    $this->actingAs($moderator)
        ->getJson(route('moderator.discount-requests.index', ['status' => 'approved']))
        ->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.id', $approved->id);

    $this->actingAs($moderator)
        ->getJson(route('moderator.discount-requests.index', ['status' => 'all', 'user_id' => $approved->user_id]))
        ->assertOk()
        ->assertJsonCount(1, 'data');
});

it('approves a request for a user who has not subscribed yet without calling Paddle', function () {
    Config::set('audit.categories.admin', true);
    $moderator = reviewModerator();
    $request = pendingDiscountRequest();
    Http::fake();

    $this->actingAs($moderator)
        ->postJson(route('moderator.discount-requests.approve', $request), ['internal_note' => 'נבדק מול גיידסטאר'])
        ->assertOk()
        ->assertJsonPath('warning', false)
        ->assertJsonPath('message', trans('messages.admin.discount_request_approved'))
        ->assertJsonPath('request.status', 'approved');

    Http::assertNothingSent();

    $request->refresh();
    expect($request->status)->toBe('approved')
        ->and($request->decided_by_id)->toBe($moderator->id)
        ->and($request->decided_at)->not->toBeNull()
        ->and($request->internal_note)->toBe('נבדק מול גיידסטאר')
        ->and($request->discount_applied_at)->toBeNull();

    Mail::assertQueued(DiscountRequestApprovedEmail::class, fn (DiscountRequestApprovedEmail $mail) => $mail->hasTo($request->user->email)
        && $mail->subscription === null
        && str_contains($mail->actionUrl, '/redirect/checkout?plan=basic&yearly=true&source_surface=email&gate=discount_approved_email'));

    $audit = AdminAuditLog::query()->where('action', 'discount_request.approved')->sole();
    expect($audit->actor_id)->toBe($moderator->id)
        ->and((string) $audit->target_id)->toBe((string) $request->user_id)
        ->and($audit->meta['request_id'])->toBe($request->id);
});

it('puts the discount on an existing subscription from its next charge when approving', function (string $status) {
    $moderator = reviewModerator();
    $request = pendingDiscountRequest();
    $subscription = paddleSubscriptionFor($request->user, $status);
    Http::fake([
        '*api.paddle.com/subscriptions/*' => Http::response(['data' => ['id' => $subscription->paddle_id]], 200),
    ]);

    $this->actingAs($moderator)
        ->postJson(route('moderator.discount-requests.approve', $request))
        ->assertOk()
        ->assertJsonPath('warning', false)
        ->assertJsonPath('message', trans('messages.admin.discount_request_approved_applied'));

    Http::assertSent(fn ($sent) => $sent->method() === 'PATCH'
        && str_contains($sent->url(), 'subscriptions/' . $subscription->paddle_id)
        && data_get($sent->data(), 'discount.id') === 'dsc_nonprofit_student_50'
        && data_get($sent->data(), 'discount.effective_from') === 'next_billing_period'
        && data_get($sent->data(), 'proration_billing_mode') === 'do_not_bill');

    $request->refresh();
    expect($request->applied_subscription_id)->toBe($subscription->id)
        ->and($request->discount_applied_at)->not->toBeNull();

    Mail::assertQueued(DiscountRequestApprovedEmail::class, fn (DiscountRequestApprovedEmail $mail) => $mail->subscription?->is($subscription)
        && str_contains($mail->actionUrl, 'user-settings=billing'));
})->with(['active', 'trialing']);

it('keeps the approval when Paddle refuses the subscription update, and says so', function () {
    $moderator = reviewModerator();
    $request = pendingDiscountRequest();
    paddleSubscriptionFor($request->user);
    Http::fake([
        '*api.paddle.com/*' => Http::response(['error' => ['code' => 'internal_error', 'detail' => 'down']], 500),
    ]);

    $this->actingAs($moderator)
        ->postJson(route('moderator.discount-requests.approve', $request))
        ->assertOk()
        ->assertJsonPath('warning', true)
        ->assertJsonPath('message', trans('messages.admin.discount_request_approved_apply_failed'));

    expect($request->fresh()->status)->toBe('approved')
        ->and($request->fresh()->discount_applied_at)->toBeNull();
});

it('rejects with a reason the user is told', function () {
    Config::set('audit.categories.admin', true);
    $moderator = reviewModerator();
    $request = pendingDiscountRequest();

    $this->actingAs($moderator)
        ->postJson(route('moderator.discount-requests.reject', $request), ['reason' => ''])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('reason');

    $this->actingAs($moderator)
        ->postJson(route('moderator.discount-requests.reject', $request), [
            'reason' => 'האישור שצורף פג תוקף בשנת 2023.',
        ])
        ->assertOk()
        ->assertJsonPath('request.status', 'rejected')
        ->assertJsonPath('request.reason', 'האישור שצורף פג תוקף בשנת 2023.');

    Mail::assertQueued(DiscountRequestRejectedEmail::class, fn (DiscountRequestRejectedEmail $mail) => $mail->hasTo($request->user->email)
        && $mail->discountRequest->reason === 'האישור שצורף פג תוקף בשנת 2023.'
        && str_ends_with($mail->actionUrl, '/discount-request'));

    expect(AdminAuditLog::query()->where('action', 'discount_request.rejected')->count())->toBe(1);
});

it('decides a request only once', function () {
    $moderator = reviewModerator();
    $request = pendingDiscountRequest();

    $this->actingAs($moderator)->postJson(route('moderator.discount-requests.reject', $request), ['reason' => 'מסמך לא קריא'])->assertOk();

    $this->actingAs($moderator)
        ->postJson(route('moderator.discount-requests.approve', $request))
        ->assertStatus(409)
        ->assertJsonPath('message', trans('messages.discount_request.already_decided'));

    expect($request->fresh()->status)->toBe('rejected');
    Mail::assertNotQueued(DiscountRequestApprovedEmail::class);
});

it('opens the proof only through an audited, expiring, signed link', function () {
    Config::set('audit.categories.admin', true);
    $moderator = reviewModerator();
    $request = pendingDiscountRequest();

    $link = $this->actingAs($moderator)
        ->postJson(route('moderator.discount-requests.proof-link', $request))
        ->assertOk()
        ->assertJsonPath('expires_in', 300)
        ->assertJsonPath('mime_type', 'application/pdf')
        ->json('url');

    $audit = AdminAuditLog::query()->where('action', 'discount_request.proof_accessed')->sole();
    expect($audit->actor_id)->toBe($moderator->id)
        ->and($audit->meta['request_id'])->toBe($request->id);

    // The browser follows the link with no session at all.
    auth()->forgetGuards();
    $this->get($link)
        ->assertOk()
        ->assertHeader('X-Content-Type-Options', 'nosniff')
        ->assertHeader('Referrer-Policy', 'no-referrer');

    $unsigned = route('discount-request-proofs.download', ['discountRequest' => $request->id]);
    $this->get($unsigned)->assertForbidden();

    $this->travel(6)->minutes();
    $this->get($link)->assertForbidden();
});

it('has no link to a proof that has been purged', function () {
    $moderator = reviewModerator();
    $request = pendingDiscountRequest(attributes: [
        'status' => 'rejected',
        'decided_at' => now(),
        'proof_path' => null,
        'proof_purged_at' => now(),
    ]);

    $this->actingAs($moderator)
        ->postJson(route('moderator.discount-requests.proof-link', $request))
        ->assertNotFound();

    $this->actingAs($moderator)
        ->getJson(route('moderator.discount-requests.index', ['status' => 'rejected']))
        ->assertJsonPath('data.0.proof.available', false);
});

it('keeps the queue and the proofs away from anyone who is not staff', function () {
    $user = User::factory()->create();
    $request = pendingDiscountRequest();

    $this->actingAs($user)->getJson(route('moderator.discount-requests.index'))->assertForbidden();
    $this->actingAs($user)->postJson(route('moderator.discount-requests.approve', $request))->assertForbidden();
    $this->actingAs($user)->postJson(route('moderator.discount-requests.reject', $request), ['reason' => 'לא רלוונטי'])->assertForbidden();
    $this->actingAs($user)->postJson(route('moderator.discount-requests.proof-link', $request))->assertForbidden();

    expect($request->fresh()->status)->toBe('pending');
});
