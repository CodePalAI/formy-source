<?php

use App\Mail\DiscountRequestApprovedEmail;
use App\Mail\DiscountRequestReceivedMail;
use App\Mail\DiscountRequestRejectedEmail;
use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/*
 * Eligibility proofs are personal documents with a fixed life: deleted
 * `proof_retention_days` after the decision, at once when a request is
 * withdrawn or lapses, and with the account.
 */

beforeEach(function () {
    Storage::fake();
    Config::set('formy.discount_requests.proof_retention_days', 30);
    Config::set('formy.discount_requests.pending_expiry_days', 60);
});

function storedProofRequest(array $attributes = [], ?User $user = null): DiscountEligibilityRequest
{
    $user ??= User::factory()->create();
    $path = 'discount-proofs/' . $user->id . '/' . Str::uuid() . '/proof.pdf';
    Storage::put($path, "%PDF-1.4\n%%EOF");

    return DiscountEligibilityRequest::create(array_merge([
        'user_id' => $user->id,
        'type' => 'student',
        'organization_name' => 'אוניברסיטת תל אביב',
        'status' => DiscountEligibilityRequest::STATUS_PENDING,
        'proof_path' => $path,
        'proof_name' => 'אישור לימודים - ישראל ישראלי.pdf',
        'proof_mime' => 'application/pdf',
        'proof_size' => 14,
        'proof_sha256' => hash('sha256', $path),
    ], $attributes));
}

it('deletes a decided proof once the retention window has passed, and not before', function (string $status) {
    $fresh = storedProofRequest(['status' => $status, 'decided_at' => now()->subDays(29)]);
    $due = storedProofRequest(['status' => $status, 'decided_at' => now()->subDays(31)]);

    $this->artisan('billing:purge-discount-proofs')->assertSuccessful();

    Storage::assertExists($fresh->proof_path);
    expect($fresh->fresh()->proof_purged_at)->toBeNull();

    Storage::assertMissing($due->proof_path);
    $due->refresh();
    expect($due->proof_path)->toBeNull()
        ->and($due->proof_name)->toBeNull()
        ->and($due->proof_purged_at)->not->toBeNull()
        // The decision itself stays.
        ->and($due->status)->toBe($status)
        ->and($due->organization_name)->toBe('אוניברסיטת תל אביב');
})->with(['approved', 'rejected']);

it('keeps the proof of a request still waiting for a decision', function () {
    $pending = storedProofRequest(['created_at' => now()->subDays(59)]);

    $this->artisan('billing:purge-discount-proofs')->assertSuccessful();

    Storage::assertExists($pending->proof_path);
    expect($pending->fresh()->status)->toBe('pending');
});

it('lapses a request nobody decided, and deletes its proof', function () {
    $stale = storedProofRequest();
    DiscountEligibilityRequest::whereKey($stale->id)->update(['created_at' => now()->subDays(61)]);

    $this->artisan('billing:purge-discount-proofs')->assertSuccessful();

    $stale->refresh();
    expect($stale->status)->toBe('expired')
        ->and($stale->proof_purged_at)->not->toBeNull();
    expect(Storage::allFiles('discount-proofs/' . $stale->user_id))->toBe([]);
});

it('deletes a withdrawn request\'s proof on the next run', function () {
    $withdrawn = storedProofRequest(['status' => 'withdrawn']);

    $this->artisan('billing:purge-discount-proofs')->assertSuccessful();

    expect($withdrawn->fresh()->proof_purged_at)->not->toBeNull();
    Storage::assertMissing($withdrawn->proof_path);
});

it('is safe to run again', function () {
    storedProofRequest(['status' => 'rejected', 'decided_at' => now()->subDays(40)]);

    $this->artisan('billing:purge-discount-proofs')->assertSuccessful();
    $this->artisan('billing:purge-discount-proofs')->assertSuccessful();

    expect(DiscountEligibilityRequest::whereNotNull('proof_purged_at')->count())->toBe(1);
});

it('deletes every proof with the account', function () {
    $user = User::factory()->create();
    $pending = storedProofRequest(user: $user);
    $old = storedProofRequest(['status' => 'rejected', 'decided_at' => now()->subDay()], $user);
    $someoneElse = storedProofRequest();

    $user->delete();

    Storage::assertMissing($pending->proof_path);
    Storage::assertMissing($old->proof_path);
    expect(Storage::allFiles('discount-proofs/' . $user->id))->toBe([]);
    expect(DiscountEligibilityRequest::where('user_id', $user->id)->count())->toBe(0);
    Storage::assertExists($someoneElse->proof_path);
});

it('renders the three discount emails in Hebrew, without the proof', function () {
    $user = User::factory()->create(['name' => 'דנה כהן']);
    $request = storedProofRequest([
        'type' => 'nonprofit',
        'organization_name' => 'עמותת [קישור](https://evil.test)',
        'registration_number' => '580123456',
        'note' => 'הערה *מודגשת*',
        'reason' => 'האישור שצורף פג תוקף.',
    ], $user);

    $received = (new DiscountRequestReceivedMail($request))->render();
    expect($received)->toContain('580123456')
        ->toContain(trans('messages.discount_request.mail_no_attachment', [], 'he'))
        ->toContain('/admin/discount-requests?request=' . $request->id)
        // A name typed by a user cannot become a link in our inbox.
        ->not->toContain('href="https://evil.test"');

    $approved = (new DiscountRequestApprovedEmail($user, $request, null, 'https://formy.test/redirect/checkout?plan=lite'))->render();
    expect($approved)->toContain('שלום דנה,')
        ->toContain(trans('messages.mail.discount_request_approved.none', [], 'he'))
        ->toContain(trans('messages.mail.discount_request_approved.cta_checkout', [], 'he'));

    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::lower(Str::random(26)),
        'status' => 'trialing',
        'trial_ends_at' => now()->addDays(10),
    ]);
    $trialing = (new DiscountRequestApprovedEmail($user, $request, $subscription, 'https://formy.test/home?user-settings=billing'))->render();
    expect($trialing)->toContain(trans('messages.mail.discount_request_approved.cta_billing', [], 'he'))
        ->not->toContain(trans('messages.mail.discount_request_approved.none', [], 'he'));

    $rejected = (new DiscountRequestRejectedEmail($user, $request, 'https://formy.test/discount-request'))->render();
    expect($rejected)->toContain('האישור שצורף פג תוקף.')
        ->toContain(trans('messages.mail.discount_request_rejected.cta', [], 'he'));
});
