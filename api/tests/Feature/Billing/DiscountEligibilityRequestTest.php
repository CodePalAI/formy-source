<?php

use App\Mail\DiscountRequestReceivedMail;
use App\Models\AdminAuditLog;
use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;

/*
 * The user's side of the nonprofit / student discount: asking for it, with a
 * proof, before paying. Nothing here touches Paddle; the decision is a
 * moderator's (see Admin\DiscountRequestReviewTest).
 */

beforeEach(function () {
    Http::preventStrayRequests();
    Storage::fake();
    Mail::fake();
    Config::set('pricing.discount_id', 'dsc_nonprofit_student_50');
    Config::set('formy.sales.recipient', 'sales@formy.test');
    Config::set('audit.categories.billing', true);
});

function discountProof(string $name = 'אישור רשם העמותות.pdf', int $kilobytes = 120): UploadedFile
{
    return UploadedFile::fake()->createWithContent($name, "%PDF-1.4\n" . str_repeat('0', $kilobytes * 1024) . "\n%%EOF");
}

function nonprofitRequestPayload(array $overrides = []): array
{
    return array_merge([
        'type' => 'nonprofit',
        'organization_name' => 'עמותת אור לילדים',
        'registration_number' => '58-0123456',
        'note' => 'אנחנו עמותה קטנה שמנהלת רישום למתנדבים.',
        'proof' => discountProof(),
        'plan_family' => 'lite',
        'plan_interval' => 'monthly',
        'source_surface' => 'checkout',
    ], $overrides);
}

it('tells a user with no request that the discount can be asked for', function () {
    $user = User::factory()->create();

    $this->actingAs($user)
        ->getJson(route('subscription.discount-request.show'))
        ->assertOk()
        ->assertJsonPath('eligibility.offered', true)
        ->assertJsonPath('eligibility.percent', 50)
        ->assertJsonPath('eligibility.request', null)
        ->assertJsonPath('eligibility.can_submit', true)
        ->assertJsonPath('eligibility.subscription.state', 'none')
        ->assertJsonPath('eligibility.limits.max_proof_kb', 10240);
});

it('is not offered when no Paddle discount is configured', function () {
    Config::set('pricing.discount_id', null);
    $user = User::factory()->create();

    $this->actingAs($user)
        ->getJson(route('subscription.discount-request.show'))
        ->assertNotFound();

    $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload())
        ->assertNotFound();

    expect(DiscountEligibilityRequest::count())->toBe(0);
    expect(Storage::allFiles())->toBe([]);
});

it('stores a nonprofit request privately and tells sales without the file', function () {
    $user = User::factory()->create();

    $response = $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload())
        ->assertCreated()
        ->assertJsonPath('eligibility.request.status', 'pending')
        ->assertJsonPath('eligibility.request.type', 'nonprofit')
        ->assertJsonPath('eligibility.request.registration_number', '580123456')
        ->assertJsonPath('eligibility.can_submit', false);

    $request = DiscountEligibilityRequest::sole();
    expect($request->user_id)->toBe($user->id)
        ->and($request->status)->toBe('pending')
        ->and($request->plan_family)->toBe('lite')
        ->and($request->plan_interval)->toBe('monthly')
        ->and($request->source_surface)->toBe('checkout')
        ->and($request->proof_mime)->toBe('application/pdf')
        ->and($request->proof_name)->toBe('אישור רשם העמותות.pdf')
        ->and($request->proof_sha256)->toHaveLength(64)
        // Stored under a neutral name, never the uploaded one.
        ->and($request->proof_path)->toStartWith('discount-proofs/' . $user->id . '/')
        ->and($request->proof_path)->toEndWith('/proof.pdf');
    Storage::assertExists($request->proof_path);

    Mail::assertQueued(DiscountRequestReceivedMail::class, function (DiscountRequestReceivedMail $mail) use ($request) {
        $mail->build();

        return $mail->hasTo('sales@formy.test')
            && $mail->discountRequest->is($request)
            && $mail->attachments === []
            && $mail->rawAttachments === []
            && $mail->diskAttachments === [];
    });

    $audit = AdminAuditLog::query()->where('action', 'billing.discount_request.submitted')->sole();
    expect($audit->category)->toBe(AdminAuditLog::CATEGORY_BILLING)
        ->and($audit->actor_id)->toBe($user->id)
        ->and($audit->meta['request_id'])->toBe($request->id);
});

it('reduces a typed registration number to its nine digits', function () {
    $user = User::factory()->create();

    $response = $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload([
            'registration_number' => '58-012 3456',
        ]));

    $response->assertCreated()
        ->assertJsonPath('eligibility.request.registration_number', '580123456');
});

it('asks a nonprofit for a valid registration number', function (?string $number) {
    $user = User::factory()->create();

    $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload([
            'registration_number' => $number,
        ]))
        ->assertUnprocessable()
        ->assertJsonValidationErrors('registration_number');

    expect(DiscountEligibilityRequest::count())->toBe(0);
})->with([
    'missing' => [null],
    'too short' => ['58012345'],
    'letters' => ['58O123456'],
]);

it('takes a student request without a registration number', function () {
    $user = User::factory()->create();

    $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), [
            'type' => 'student',
            'organization_name' => 'האוניברסיטה העברית',
            'registration_number' => '580123456',
            'proof' => UploadedFile::fake()->image('student-card.jpg'),
        ])
        ->assertCreated()
        ->assertJsonPath('eligibility.request.type', 'student')
        // A student has no registration number to keep.
        ->assertJsonPath('eligibility.request.registration_number', null);

    expect(DiscountEligibilityRequest::sole()->proof_mime)->toBe('image/jpeg');
});

it('refuses a proof that is not a PDF or an image', function () {
    $user = User::factory()->create();

    $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload([
            'proof' => UploadedFile::fake()->createWithContent('proof.html', '<html><script>alert(1)</script></html>'),
        ]))
        ->assertUnprocessable()
        ->assertJsonValidationErrors('proof');

    expect(DiscountEligibilityRequest::count())->toBe(0);
    expect(Storage::allFiles())->toBe([]);
});

it('refuses a file whose contents do not match its PDF name', function () {
    $user = User::factory()->create();

    $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload([
            'proof' => UploadedFile::fake()->createWithContent('proof.pdf', 'just some plain text pretending to be a pdf'),
        ]))
        ->assertUnprocessable()
        ->assertJsonValidationErrors('proof');

    expect(DiscountEligibilityRequest::count())->toBe(0);
    expect(Storage::allFiles())->toBe([]);
});

it('refuses a proof over the size limit', function () {
    Config::set('formy.discount_requests.max_proof_kb', 100);
    $user = User::factory()->create();

    $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload([
            'proof' => discountProof(kilobytes: 150),
        ]))
        ->assertUnprocessable()
        ->assertJsonValidationErrors('proof');
});

it('keeps one open request per account', function () {
    $user = User::factory()->create();
    $this->actingAs($user)->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload())->assertCreated();

    $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload())
        ->assertStatus(409)
        ->assertJsonPath('message', trans('messages.discount_request.already_pending'));

    expect(DiscountEligibilityRequest::count())->toBe(1);
    // The refused upload is not left behind.
    expect(Storage::allFiles())->toHaveCount(1);
});

it('takes no new request once the discount is approved', function () {
    $user = User::factory()->create();
    DiscountEligibilityRequest::create([
        'user_id' => $user->id,
        'type' => 'student',
        'organization_name' => 'הטכניון',
        'status' => DiscountEligibilityRequest::STATUS_APPROVED,
        'decided_at' => now(),
    ]);

    $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload())
        ->assertStatus(409)
        ->assertJsonPath('message', trans('messages.discount_request.already_approved'));

    $this->actingAs($user)
        ->getJson(route('subscription.discount-request.show'))
        ->assertJsonPath('eligibility.request.status', 'approved')
        ->assertJsonPath('eligibility.can_submit', false);
});

it('lets a rejected user try again, but not endlessly', function () {
    $user = User::factory()->create();
    foreach (range(1, 3) as $attempt) {
        DiscountEligibilityRequest::create([
            'user_id' => $user->id,
            'type' => 'nonprofit',
            'organization_name' => 'עמותה ' . $attempt,
            'registration_number' => '580123456',
            'status' => DiscountEligibilityRequest::STATUS_REJECTED,
            'reason' => 'המסמך אינו קריא',
            'decided_at' => now(),
        ]);
    }

    $this->actingAs($user)
        ->getJson(route('subscription.discount-request.show'))
        ->assertJsonPath('eligibility.request.status', 'rejected')
        ->assertJsonPath('eligibility.request.reason', 'המסמך אינו קריא')
        ->assertJsonPath('eligibility.can_submit', false);

    $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload())
        ->assertStatus(429);

    $this->travel(31)->days();

    $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload())
        ->assertCreated();
});

it('withdraws an open request and deletes its proof at once', function () {
    $user = User::factory()->create();
    $this->actingAs($user)->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload())->assertCreated();
    $path = DiscountEligibilityRequest::sole()->proof_path;

    $this->actingAs($user)
        ->deleteJson(route('subscription.discount-request.destroy'))
        ->assertOk()
        ->assertJsonPath('eligibility.request.status', 'withdrawn')
        ->assertJsonPath('eligibility.can_submit', true);

    $request = DiscountEligibilityRequest::sole();
    expect($request->status)->toBe('withdrawn')
        ->and($request->proof_path)->toBeNull()
        ->and($request->proof_name)->toBeNull()
        ->and($request->proof_purged_at)->not->toBeNull()
        // Kept so a reviewer can still spot the same file on another account.
        ->and($request->proof_sha256)->toHaveLength(64);
    Storage::assertMissing($path);

    expect(AdminAuditLog::query()->where('action', 'billing.discount_request.withdrawn')->count())->toBe(1);

    $this->actingAs($user)
        ->deleteJson(route('subscription.discount-request.destroy'))
        ->assertNotFound();
});

it('rate-limits submissions on top of the per-account rules', function () {
    $this->withMiddleware(ThrottleRequests::class);
    $user = User::factory()->create();

    foreach (range(1, 5) as $attempt) {
        $this->actingAs($user)
            ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload(['registration_number' => '1']))
            ->assertUnprocessable();
    }

    $this->actingAs($user)
        ->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload())
        ->assertStatus(429);
});

it('requires a signed-in user', function () {
    $this->getJson(route('subscription.discount-request.show'))->assertUnauthorized();
    $this->postJson(route('subscription.discount-request.store'), nonprofitRequestPayload())->assertUnauthorized();
});

it('shows the requester\'s address as text in the sales email, never as a link', function () {
    // A quoted local part passes email:filter, so an address can carry Markdown.
    $user = User::factory()->create(['email' => '"[x](https://evil.example)"@example.com']);
    $request = (new DiscountEligibilityRequest())->forceFill([
        'id' => 1,
        'user_id' => $user->id,
        'type' => DiscountEligibilityRequest::TYPE_NONPROFIT,
        'organization_name' => 'עמותת בדיקה',
        'status' => 'pending',
    ])->setRelation('user', $user);

    $html = (new DiscountRequestReceivedMail($request))->render();

    expect($html)->not->toContain('href="https://evil.example')
        ->and($html)->toContain('[x](https://evil.example)');
});
