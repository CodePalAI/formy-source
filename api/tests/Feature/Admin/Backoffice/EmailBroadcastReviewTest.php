<?php

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailBroadcastRecipient;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Models\Email\EmailSegment;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailAudienceResolver;
use App\Service\Email\EmailBroadcastDispatcher;
use App\Service\Email\EmailAudiencePreview;
use App\Service\Email\EmailConsentService;
use App\Service\Email\EmailDeliverabilityGuard;
use App\Service\Email\EmailTemplateRenderer;
use App\Service\Email\EmailTemplateValidator;
use App\Service\Observability\QueueWatchdog;
use App\Service\Observability\SchedulerWatchdog;
use Illuminate\Mail\Transport\ArrayTransport;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mime\RawMessage;
use Tests\TestHelpers\EmailBroadcastTestHelpers;

uses(EmailBroadcastTestHelpers::class);

beforeEach(function () {
    Carbon::setTestNow('2026-09-14 12:00:00');
    config([
        'email.broadcasts.enabled' => true,
        'email.send_window.categories' => [],
        'email.consent.enabled' => true,
        'email.ledger.enabled' => true,
        'email.deliverability.enabled' => true,
        'email.deliverability.cache_seconds' => 0,
        'email.advertising_label.text' => 'Ad',
        'email.advertising_label.categories' => ['marketing'],
        'opnform.admin_emails' => ['review-admin@example.test'],
        // Senders on example.test are this suite's own; Formy's templates may
        // send only from an allowed domain (SenderDomainPolicy).
        'email.allowed_sender_domains' => 'formy.co.il,example.test',
    ]);
    $this->transport = $this->useBroadcastTransport();
    $this->admin = User::factory()->create(['email' => 'review-admin@example.test']);
    $this->actingAs($this->admin);
    $this->target = User::factory()->create(['name' => 'Actual Person', 'email' => 'actual@example.test']);
    $this->template = EmailTemplate::factory()->active()->create([
        'category' => 'marketing',
        'from_name' => 'Original Sender',
        'from_email' => 'original-sender@example.test',
        'reply_to' => 'original-reply@example.test',
        'content' => ['he' => [
            'subject' => 'Hello {{ user.first_name }}',
            'blocks' => [
                ['type' => 'paragraph', 'text' => '{{ user.name }} {{ user.email }} {{ user.created_at }}'],
                ['type' => 'button', 'text' => 'Unsubscribe', 'url' => '{{ unsubscribe_url }}'],
            ],
        ]],
    ]);
    $this->broadcast = EmailBroadcast::factory()->create([
        'template_key' => $this->template->key,
        'audience_filter' => ['all' => [['key' => 'user_ids', 'value' => [$this->target->id]]]],
    ]);
    $this->url = '/admin/email-broadcasts/'.$this->broadcast->uuid;
});

afterEach(fn () => Carbon::setTestNow());

it('offers editable product cohorts and template identities without replacing the catalogue', function () {
    $options = $this->getJson('/admin/email-broadcasts/options')->assertOk()->json();
    expect(array_column($options['presets'], 'key'))->toBe([
        'no_forms', 'new_users_7d', 'new_users_24h', 'unverified_email', 'stalled_signups', 'onboarding_second_week',
        'forms_without_submissions', 'unpublished_forms', 'live_and_collecting', 'power_users',
        'active_last_7d', 'slipping_away', 'inactive_30d', 'dormant_90d',
        'free_plan', 'upgrade_candidates', 'trialing', 'paying_customers', 'past_due',
        'paused_subscription', 'canceled_subscription', 'admins',
    ]);
    foreach ($options['presets'] as $preset) {
        expect(app(EmailAudienceResolver::class)->validationErrors($preset['filter']))->toBe([]);
    }
    expect(array_column(array_filter($options['presets'], fn ($preset) => $preset['featured'] ?? false), 'key'))->toBe([
        'no_forms', 'new_users_7d', 'unverified_email', 'forms_without_submissions', 'unpublished_forms', 'inactive_30d',
    ]);
    expect($options['templates'][0]['uuid'])->toBe($this->template->uuid)
        ->and(array_column($options['filters'], 'key'))->toContain('forms_count', 'last_seen_days_ago');
});

it('uses real authors rather than teammates and excludes deleted forms while counting partial submissions', function () {
    $workspace = $this->createUserWorkspace($this->target);
    $teammate = User::factory()->create();
    $workspace->users()->attach($teammate, ['role' => 'user']);
    $form = $this->createForm($this->target, $workspace, ['visibility' => 'private']);
    $resolver = app(EmailAudienceResolver::class);
    $noForms = ['all' => [
        ['key' => 'user_ids', 'value' => [$this->target->id, $teammate->id]],
        ['key' => 'forms_count', 'value' => ['max' => 0]],
    ]];
    expect($resolver->resolve($noForms)->pluck('users.id')->all())->toBe([$teammate->id]);

    $form->submissions()->create(['status' => 'partial', 'data' => []]);
    expect($resolver->resolve(['all' => [
        ['key' => 'user_ids', 'value' => [$this->target->id]],
        ['key' => 'has_submissions', 'value' => true],
    ]])->count())->toBe(1);
    $form->delete();
    expect($resolver->resolve($noForms)->orderBy('users.id')->pluck('users.id')->all())
        ->toBe([$this->target->id, $teammate->id]);
});

it('keeps never-active new users out of the thirty-day preset', function () {
    $this->target->forceFill(['created_at' => now()->subDays(31), 'last_seen_at' => null])->save();
    $new = User::factory()->create(['created_at' => now()->subDays(2), 'last_seen_at' => null]);
    $preset = collect(app(EmailAudienceResolver::class)->presets())->firstWhere('key', 'inactive_30d');
    $ids = app(EmailAudienceResolver::class)->resolve($preset['filter'])->pluck('users.id');
    expect($ids)->toContain($this->target->id)->not->toContain($new->id);
});

it('reconciles category-aware exclusions and deduplication while retaining legacy count and sample', function () {
    $duplicate = User::factory()->create(['email' => 'ACTUAL@example.test']);
    $blocked = User::factory()->create(['blocked_at' => now()]);
    $missing = User::factory()->create(['email' => '   ']);
    $invalid = User::factory()->create(['email' => 'not-an-address']);
    $unsubscribed = User::factory()->create();
    $preference = User::factory()->create();
    $expired = User::factory()->create();
    $consent = app(EmailConsentService::class);
    $consent->suppress($unsubscribed->email, 'optional', 'unsubscribe');
    $consent->setPreference($preference, 'marketing', false);
    $consent->suppress($expired->email, 'all', 'hard_bounce')->update(['expires_at' => now()->subMinute()]);
    $filter = ['all' => [['key' => 'user_ids', 'value' => [
        $this->target->id, $duplicate->id, $blocked->id, $missing->id, $invalid->id,
        $unsubscribed->id, $preference->id, $expired->id,
    ]]]];

    $unknown = $this->postJson('/admin/email-broadcasts/preview', ['filter' => $filter])
        ->assertOk()->assertJsonPath('count', 7)->assertJsonPath('matched_count', 8)
        ->assertJsonPath('eligible_count', null)->assertJsonPath('excluded_count', null);
    expect(array_column($unknown->json('recipients.data'), 'eligible'))->toBe(array_fill(0, 8, null));

    $known = $this->postJson('/admin/email-broadcasts/preview', [
        'filter' => $filter, 'template_key' => $this->template->key, 'per_page' => 2,
        'eligibility' => 'excluded', 'page' => 2,
    ])->assertOk()->assertJsonPath('matched_count', 8)->assertJsonPath('eligible_count', 2)
        ->assertJsonPath('excluded_count', 6)->assertJsonPath('recipients.total', 6)
        ->assertJsonPath('recipients.current_page', 2)->assertJsonPath('recipients.last_page', 3);
    expect($known->json('excluded_by_reason'))->toBe([
        'duplicate_email' => 1, 'invalid_email' => 1, 'missing_email' => 1,
        'preference' => 1, 'unsubscribe' => 1, 'user_blocked' => 1,
    ])->and($known->json('recipients.data'))->toHaveCount(2);

    $this->postJson('/admin/email-broadcasts/preview', [
        'filter' => $filter, 'template_key' => $this->template->key, 'q' => $preference->email,
    ])->assertOk()->assertJsonPath('eligible_count', 2)->assertJsonPath('recipients.total', 1);
    expect(EmailMessage::count())->toBe(0);
    $this->assertBroadcastSentCount(0);
});

it('distinguishes known zero from unknown and respects protected categories', function () {
    app(EmailConsentService::class)->suppress($this->target->email, 'optional', 'unsubscribe');
    $payload = ['filter' => $this->broadcast->audience(), 'template_key' => $this->template->key];
    $this->postJson('/admin/email-broadcasts/preview', $payload)->assertOk()
        ->assertJsonPath('eligible_count', 0)->assertJsonPath('excluded_count', 1);
    $this->template->update(['category' => 'transactional']);
    $this->postJson('/admin/email-broadcasts/preview', $payload)->assertOk()
        ->assertJsonPath('eligible_count', 1)->assertJsonPath('excluded_count', 0);
    app(EmailConsentService::class)->suppress($this->target->email, 'all', 'hard_bounce');
    $this->postJson('/admin/email-broadcasts/preview', $payload)->assertOk()
        ->assertJsonPath('eligible_count', 0)->assertJsonPath('excluded_by_reason.hard_bounce', 1);
});

it('batches consent reads instead of issuing them for each recipient', function () {
    User::factory()->count(501)->create();
    User::factory()->create(['email' => 'ACTUAL@example.test']);
    $queries = [];
    DB::listen(function ($query) use (&$queries) {
        if (str_contains($query->sql, 'email_preferences') || str_contains($query->sql, 'email_suppressions')) {
            $queries[] = $query->sql;
        }
    });
    $this->postJson('/admin/email-broadcasts/preview', [
        'filter' => ['all' => []], 'template_key' => $this->template->key, 'per_page' => 1,
        'page' => 2, 'q' => 'actual@example.test',
    ])->assertOk()->assertJsonCount(1, 'recipients.data')->assertJsonPath('matched_count', 504)
        ->assertJsonPath('eligible_count', 503)->assertJsonPath('recipients.total', 2)
        ->assertJsonPath('recipients.data.0.exclusion_reason', 'duplicate_email');
    expect(count($queries))->toBeLessThanOrEqual(4);
});

it('rejects malformed preview and review input', function (string $endpoint, array $data) {
    $path = $endpoint === 'preview' ? '/admin/email-broadcasts/preview' : $this->url.'/review';
    $this->postJson($path, $data)->assertUnprocessable();
    $this->assertBroadcastSentCount(0);
})->with([
    ['preview', ['filter' => ['all' => []], 'template_key' => 'missing.template']],
    ['preview', ['filter' => ['all' => []], 'page' => 0]],
    ['preview', ['filter' => ['all' => []], 'per_page' => 101]],
    ['preview', ['filter' => ['all' => []], 'eligibility' => 'eligible']],
    ['preview', ['filter' => ['all' => []], 'eligibility' => 'invalid']],
    ['review', ['action' => 'run_now']],
    ['review', ['action' => 'schedule']],
    ['review', ['action' => 'schedule', 'scheduled_at' => '2000-01-01']],
]);

it('restricts audience inspection and review to authenticated admins', function () {
    $this->actingAs($this->target);
    $this->postJson($this->url.'/review', ['action' => 'send'])->assertForbidden();
    $this->postJson('/admin/email-broadcasts/preview', ['filter' => ['all' => []]])->assertForbidden();
    $this->postJson($this->url.'/transition', ['action' => 'send', 'review_fingerprint' => str_repeat('0', 64)])->assertForbidden();
    auth()->forgetGuards();
    $this->postJson($this->url.'/review', ['action' => 'send'])->assertUnauthorized();
});

it('renders exactly the saved identity and makes preview actions inert without writing mail or recipients', function () {
    $this->broadcast->update(['context' => [
        'user' => ['name' => 'Wrong Person', 'email' => 'wrong@example.test', 'created_at' => '1999-01-01'],
        'recipient' => ['email' => 'wrong@example.test'],
        'unsubscribe_url' => 'https://example.test/dangerous-action',
    ]]);
    $review = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk()
        ->assertJsonPath('can_proceed', true)->assertJsonPath('preview.subject', 'Ad: Hello Actual')
        ->assertJsonPath('preview.recipient.email', $this->target->email);
    expect($review->json('preview.html'))->toContain('Actual Person', 'actual@example.test', '2026-09-14', '#email-preview')
        ->not->toContain('Wrong Person', 'wrong@example.test', '1999-01-01', 'dangerous-action')
        ->and(EmailMessage::count())->toBe(0)
        ->and(EmailMessageEvent::count())->toBe(0)
        ->and($this->broadcast->recipients()->count())->toBe(0)
        ->and($this->broadcast->fresh()->dispatch_snapshot)->toBeNull();
    $this->assertBroadcastSentCount(0);
});

it('requires approval for every high-impact HTTP transition', function (string $action) {
    $this->postJson($this->url.'/transition', [
        'action' => $action, 'scheduled_at' => now()->addHour()->toIso8601String(),
    ])->assertUnprocessable()->assertJsonValidationErrors('review_fingerprint');
    expect($this->broadcast->recipients()->count())->toBe(0);
    $this->assertBroadcastSentCount(0);
})->with(['send', 'schedule', 'resume']);

it('disables executable markup and network loads in raw HTML review content', function () {
    $this->template->update([
        'body_format' => 'html',
        'content' => ['he' => [
            'subject' => 'Review',
            'html' => '<html><head><meta http-equiv="refresh" content="0;url=https://example.test/action"></head>'
                .'<body onload="location.reload()"><script>alert(1)</script><iframe src="https://example.test/frame"></iframe>'
                .'<a href="{{ unsubscribe_url }}">Unsubscribe</a><img src="https://example.test/pixel"></body></html>',
        ]],
    ]);
    $html = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk()->json('preview.html');
    expect($html)->toContain('Content-Security-Policy', "default-src 'none'", 'img-src data:', '#email-preview')
        ->not->toContain('<script', '<iframe', 'onload=', 'http-equiv="refresh"');
    $this->assertBroadcastSentCount(0);
});

it('rejects stale reviews before any recipient or approval write', function (string $change) {
    $replacement = User::factory()->create(['name' => 'Replacement']);
    $segment = EmailSegment::factory()->create(['filter' => $this->broadcast->audience()]);
    $this->broadcast->update(['email_segment_id' => $segment->id, 'audience_filter' => null]);
    $review = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk()->assertJsonPath('can_proceed', true);
    match ($change) {
        'template_content' => $this->template->update(['content' => ['he' => [
            'subject' => 'Changed without incrementing the version',
            'blocks' => [['type' => 'paragraph', 'text' => '{{ unsubscribe_url }}']],
        ]]]),
        'template_sender' => $this->template->update(['from_email' => 'changed@example.test']),
        'template_status' => $this->template->update(['status' => 'draft']),
        'template_deleted' => $this->template->delete(),
        'same_count_segment' => $segment->update(['filter' => ['all' => [['key' => 'user_ids', 'value' => [$replacement->id]]]]]),
        'context' => $this->broadcast->update(['context' => ['announcement' => 'changed']]),
        'throttle' => $this->broadcast->update(['throttle_per_minute' => 3]),
        'settings' => config(['email.send_window.quiet_start' => 19]),
        'sender_defaults' => config(['mail.from.address' => 'new-default@example.test']),
        'disabled' => config(['email.broadcasts.enabled' => false]),
        'preference' => app(EmailConsentService::class)->setPreference($this->target, 'marketing', false),
        'address' => $this->target->update(['email' => 'renamed@example.test']),
        'name' => $this->target->update(['name' => 'Renamed Person']),
        'blocked' => $this->target->update(['blocked_at' => now()]),
    };

    $this->postJson($this->url.'/transition', [
        'action' => 'send', 'review_fingerprint' => $review->json('fingerprint'),
    ])->assertStatus(409)->assertJsonPath('code', 'review_stale');
    expect($this->broadcast->fresh()->dispatch_snapshot)->toBeNull()
        ->and($this->broadcast->fresh()->audience_locked_at)->toBeNull()
        ->and($this->broadcast->recipients()->count())->toBe(0)
        ->and(EmailMessage::count())->toBe(0);
    $this->assertBroadcastSentCount(0);
})->with([
    'template_content', 'template_sender', 'template_status', 'template_deleted', 'same_count_segment',
    'context', 'throttle', 'settings', 'sender_defaults', 'disabled', 'preference', 'address', 'name', 'blocked',
]);

it('detects same-count cohort substitution even when the filter itself is unchanged', function () {
    $replacement = User::factory()->create(['created_at' => now()->subDays(30)]);
    $this->broadcast->update(['audience_filter' => ['all' => [
        ['key' => 'user_ids', 'value' => [$this->target->id, $replacement->id]],
        ['key' => 'registered_days_ago', 'value' => ['max' => 7]],
    ]]]);
    $review = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk();
    $this->target->forceFill(['created_at' => now()->subDays(30)])->save();
    $replacement->forceFill(['created_at' => now()])->save();
    $this->postJson($this->url.'/transition', [
        'action' => 'send', 'review_fingerprint' => $review->json('fingerprint'),
    ])->assertStatus(409)->assertJsonPath('code', 'review_stale');
    expect($this->broadcast->recipients()->count())->toBe(0);
});

it('rolls back materialization if the actual written identity digest differs', function () {
    $review = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk();
    $projection = Mockery::mock(EmailAudiencePreview::class, [
        app(EmailAudienceResolver::class), app(EmailConsentService::class),
    ])->makePartial();
    $projection->shouldReceive('materializedDigest')->once()->andReturn(str_repeat('0', 64));
    app()->instance(EmailAudiencePreview::class, $projection);
    app()->forgetInstance(EmailBroadcastDispatcher::class);
    $this->postJson($this->url.'/transition', [
        'action' => 'send', 'review_fingerprint' => $review->json('fingerprint'),
    ])->assertStatus(409);
    expect($this->broadcast->recipients()->count())->toBe(0)
        ->and($this->broadcast->fresh()->dispatch_snapshot)->toBeNull();
    $this->assertBroadcastSentCount(0);
});

it('pins full content and sender configuration across batches', function () {
    $second = User::factory()->create(['name' => 'Second Person']);
    $this->broadcast->update([
        'throttle_per_minute' => 1,
        'audience_filter' => ['all' => [['key' => 'user_ids', 'value' => [$this->target->id, $second->id]]]],
    ]);
    $this->reviewedBroadcastTransition($this->broadcast, 'send')->assertOk()
        ->assertJsonPath('approved_template_version', 1)->assertJsonPath('membership', 'locked');
    $this->template->forceFill([
        'version' => 2, 'from_email' => 'changed@example.test', 'reply_to' => 'changed-reply@example.test',
        'content' => ['he' => ['subject' => 'Changed', 'blocks' => [['type' => 'paragraph', 'text' => 'New content']]]],
    ])->save();
    app(EmailBroadcastDispatcher::class)->drain($this->broadcast->fresh());
    $sent = $this->transport->messages()->last()->getOriginalMessage();
    expect($sent->getSubject())->toBe('Ad: Hello Second')
        ->and($sent->getFrom()[0]->getAddress())->toBe('original-sender@example.test')
        ->and($sent->getReplyTo()[0]->getAddress())->toBe('original-reply@example.test')
        ->and(EmailMessage::latest('id')->first()->metadata['template_version'])->toBe(1);
    $this->assertBroadcastSentCount(2);
    expect($this->getJson($this->url)->json('data'))->not->toHaveKey('dispatch_snapshot');
});

it('normalizes excluded non-ASCII addresses consistently during approval and materialization', function () {
    $invalid = User::factory()->create(['email' => 'Ä@example.test']);
    $this->broadcast->update(['audience_filter' => ['all' => [
        ['key' => 'user_ids', 'value' => [$this->target->id, $invalid->id]],
    ]]]);
    $this->reviewedBroadcastTransition($this->broadcast, 'send')->assertOk()
        ->assertJsonPath('sent_count', 1)->assertJsonPath('skipped_count', 1);
    expect($this->broadcast->recipients()->where('user_id', $invalid->id)->value('skip_reason'))->toBe('invalid_email');
    $this->assertBroadcastSentCount(1);
});

it('pins inherited sender and rendering defaults without freezing live delivery policy', function () {
    $this->template->update(['from_email' => null, 'from_name' => null, 'reply_to' => null]);
    config([
        'app.name' => 'Original Brand',
        'mail.from' => ['address' => 'default@example.test', 'name' => 'Original Default'],
        'email.sender_identity.contact' => 'original-support@example.test',
        'mail.reply_to' => ['address' => 'original-global-reply@example.test', 'name' => 'Original Reply'],
    ]);
    $second = User::factory()->create(['name' => 'Second Person']);
    $this->broadcast->update([
        'throttle_per_minute' => 1,
        'audience_filter' => ['all' => [['key' => 'user_ids', 'value' => [$this->target->id, $second->id]]]],
    ]);
    $review = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk()
        ->assertJsonPath('sender.from.address', 'default@example.test');
    $this->postJson($this->url.'/transition', [
        'action' => 'send', 'review_fingerprint' => $review->json('fingerprint'),
    ])->assertOk();
    config([
        'app.name' => 'Changed Brand',
        'mail.from' => ['address' => 'changed-default@example.test', 'name' => 'Changed Default'],
        'email.sender_identity.contact' => 'changed-support@example.test',
        'mail.reply_to' => ['address' => 'changed-global-reply@example.test', 'name' => 'Changed Reply'],
        'email.advertising_label.text' => 'Changed Label',
    ]);
    $this->transport = $this->useBroadcastTransport();
    $dispatcher = app(EmailBroadcastDispatcher::class);
    app(EmailDeliverabilityGuard::class)->pause('manual');
    $dispatcher->drain($this->broadcast->fresh());
    $this->assertBroadcastSentCount(0);
    app(EmailDeliverabilityGuard::class)->resume();
    $dispatcher->drain($this->broadcast->fresh());
    $sent = $this->transport->messages()->sole()->getOriginalMessage();
    expect($sent->getSubject())->toBe('Ad: Hello Second')
        ->and($sent->getFrom()[0]->getAddress())->toBe('default@example.test')
        ->and(array_map(fn ($address) => $address->getAddress(), $sent->getReplyTo()))
        ->toBe(['original-global-reply@example.test', 'original-support@example.test'])
        ->and($sent->getHtmlBody())->toContain('Original Brand', 'original-support@example.test')
        ->not->toContain('Changed Brand', 'changed-support@example.test')
        ->and(config('app.name'))->toBe('Changed Brand')
        ->and(config('email.advertising_label.text'))->toBe('Changed Label')
        ->and(config()->has('mail.mailers.array.from'))->toBeFalse();
});

it('preserves an intentionally empty reply destination after approval', function () {
    config([
        'email.sender_identity.contact' => null, 'formy.support_email' => null,
        'mail.reply_to' => null,
    ]);
    $this->template->update(['reply_to' => null]);
    $this->reviewedBroadcastTransition($this->broadcast, 'send')->assertOk()->assertJsonPath('sent_count', 1);
    expect($this->transport->messages()->sole()->getOriginalMessage()->getReplyTo())->toBe([]);
});

it('keeps the approved templates live status and identity as kill switches', function (string $change) {
    $second = User::factory()->create();
    $this->broadcast->update([
        'throttle_per_minute' => 1,
        'audience_filter' => ['all' => [['key' => 'user_ids', 'value' => [$this->target->id, $second->id]]]],
    ]);
    $this->reviewedBroadcastTransition($this->broadcast, 'send')->assertOk();
    match ($change) {
        'archived' => $this->template->update(['status' => 'archived']),
        'deleted' => $this->template->delete(),
        'replaced' => $this->template->forceFill(['uuid' => (string) \Illuminate\Support\Str::uuid()])->save(),
    };
    app(EmailBroadcastDispatcher::class)->drain($this->broadcast->fresh());
    expect($this->broadcast->fresh()->status)->toBe('cancelled')
        ->and($this->broadcast->fresh()->stopped_reason)->toBe('template_unavailable');
    $this->assertBroadcastSentCount(1);
})->with(['archived', 'deleted', 'replaced']);

it('keeps scheduled membership live at execution while freezing approved template and criteria', function () {
    $segment = EmailSegment::factory()->create(['filter' => ['all' => [
        ['key' => 'is_admin', 'value' => false],
        ['key' => 'registered_days_ago', 'value' => ['max' => 7]],
    ]]]);
    $this->broadcast->update(['email_segment_id' => $segment->id, 'audience_filter' => null]);
    $this->reviewedBroadcastTransition($this->broadcast, 'schedule', [
        'scheduled_at' => now()->addMinute()->toIso8601String(),
    ])->assertOk()->assertJsonPath('membership', 'at_start');
    expect($this->broadcast->recipients()->count())->toBe(0);
    $new = User::factory()->create(['name' => 'New Member']);
    $segment->update(['filter' => ['all' => [['key' => 'user_ids', 'value' => []]]]]);
    $this->template->update(['content' => ['he' => ['subject' => 'Wrong', 'blocks' => []]]]);
    Carbon::setTestNow(now()->addMinutes(2));
    app(EmailBroadcastDispatcher::class)->tick();
    expect($this->broadcast->recipients()->pluck('user_id')->all())->toBe([$this->target->id, $new->id])
        ->and($this->transport->messages()->last()->getOriginalMessage()->getSubject())->toBe('Ad: Hello New');
});

it('clears scheduling and approval atomically when unscheduled or edited', function (string $action) {
    $this->reviewedBroadcastTransition($this->broadcast, 'schedule', [
        'scheduled_at' => now()->addHour()->toIso8601String(),
    ])->assertOk();
    $response = $action === 'unschedule'
        ? $this->postJson($this->url.'/transition', ['action' => 'unschedule'])
        : $this->putJson($this->url, [
            'name' => 'Edited campaign', 'template_key' => $this->template->key,
            'audience_filter' => $this->broadcast->audience(),
        ]);
    $response->assertOk()->assertJsonPath('status', 'draft')->assertJsonPath('scheduled_at', null)
        ->assertJsonPath('approved_at', null);
    expect($this->broadcast->fresh()->dispatch_snapshot)->toBeNull();
    $this->assertBroadcastSentCount(0);
})->with(['unschedule', 'edit']);

it('does not start an edited draft from the schedulers stale due list', function () {
    $this->reviewedBroadcastTransition($this->broadcast, 'schedule', [
        'scheduled_at' => now()->addMinute()->toIso8601String(),
    ])->assertOk();
    Carbon::setTestNow(now()->addMinutes(2));
    $changed = false;
    EmailBroadcast::retrieved(function (EmailBroadcast $loaded) use (&$changed) {
        if ($loaded->id === $this->broadcast->id && ! $changed && $loaded->status === 'scheduled') {
            $changed = true;
            EmailBroadcast::whereKey($loaded->id)->update([
                'name' => 'Edited before scheduler acquired lock', 'status' => 'draft',
                'scheduled_at' => null, 'dispatch_snapshot' => null,
            ]);
        }
    });
    expect(app(EmailBroadcastDispatcher::class)->tick()['released'])->toBe(0)
        ->and($this->broadcast->fresh()->status)->toBe('draft')
        ->and($this->broadcast->recipients()->count())->toBe(0);
    $this->assertBroadcastSentCount(0);
});

it('refuses a scheduled edit after the scheduler has acquired the send state', function () {
    $this->reviewedBroadcastTransition($this->broadcast, 'schedule', [
        'scheduled_at' => now()->addMinute()->toIso8601String(),
    ])->assertOk();
    app(EmailDeliverabilityGuard::class)->pause('manual');
    Carbon::setTestNow(now()->addMinutes(2));
    app(EmailBroadcastDispatcher::class)->tick();
    $approval = $this->broadcast->fresh()->dispatch_snapshot;
    $this->putJson($this->url, [
        'name' => 'Late edit', 'template_key' => $this->template->key,
        'audience_filter' => $this->broadcast->audience(),
    ])->assertUnprocessable()->assertJsonValidationErrors('status');
    expect($this->broadcast->fresh()->dispatch_snapshot)->toBe($approval)
        ->and($this->broadcast->fresh()->status)->toBe('sending');
    $this->assertBroadcastSentCount(0);
});

it('reviews only remaining locked identities on resume and preserves original content', function () {
    $second = User::factory()->create(['name' => 'Remaining Person']);
    $this->broadcast->update([
        'throttle_per_minute' => 1,
        'audience_filter' => ['all' => [['key' => 'user_ids', 'value' => [$this->target->id, $second->id]]]],
    ]);
    $this->reviewedBroadcastTransition($this->broadcast, 'send')->assertOk();
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->pause($this->broadcast->fresh());
    $new = User::factory()->create();
    $this->broadcast->update(['audience_filter' => ['all' => [['key' => 'user_ids', 'value' => [$new->id]]]]]);
    $this->template->update(['content' => ['he' => ['subject' => 'Wrong', 'blocks' => []]]]);
    $review = $this->postJson($this->url.'/review', ['action' => 'resume'])->assertOk()
        ->assertJsonPath('audience.matched_count', 1)->assertJsonPath('preview.recipient.id', $second->id)
        ->assertJsonPath('preview.subject', 'Ad: Hello Remaining')->assertJsonPath('delivery.membership', 'locked');
    $this->postJson($this->url.'/transition', [
        'action' => 'resume', 'review_fingerprint' => $review->json('fingerprint'),
    ])->assertOk()->assertJsonPath('status', 'sending');
    $this->assertBroadcastSentCount(1);
    $dispatcher->drain($this->broadcast->fresh());
    $this->assertBroadcastSentCount(2);
    expect($this->broadcast->recipients()->where('user_id', $new->id)->exists())->toBeFalse();
});

it('invalidates a resume review when an outstanding stored identity changes', function () {
    $second = User::factory()->create();
    $this->broadcast->update([
        'throttle_per_minute' => 1,
        'audience_filter' => ['all' => [['key' => 'user_ids', 'value' => [$this->target->id, $second->id]]]],
    ]);
    $this->reviewedBroadcastTransition($this->broadcast, 'send')->assertOk();
    app(EmailBroadcastDispatcher::class)->pause($this->broadcast->fresh());
    $review = $this->postJson($this->url.'/review', ['action' => 'resume'])->assertOk()->assertJsonPath('can_proceed', true);
    $second->update(['email' => 'changed-after-resume-review@example.test']);
    $this->postJson($this->url.'/transition', [
        'action' => 'resume', 'review_fingerprint' => $review->json('fingerprint'),
    ])->assertStatus(409)->assertJsonPath('code', 'review_stale');
    expect($this->broadcast->fresh()->status)->toBe('paused');
    $this->assertBroadcastSentCount(1);
});

it('finishes an entirely resolved campaign even when the last accepted delivery was paused', function () {
    $dispatcher = app(EmailBroadcastDispatcher::class);
    Event::listen(\Illuminate\Mail\Events\MessageSent::class, function () use ($dispatcher) {
        $dispatcher->pause($this->broadcast->fresh());
    });
    $this->reviewedBroadcastTransition($this->broadcast, 'send')->assertOk()->assertJsonPath('status', 'sent')
        ->assertJsonPath('remaining', 0)->assertJsonPath('sent_count', 1);
});

it('reports deliberate holds without treating them as recipient exclusions or worker health', function () {
    app(EmailDeliverabilityGuard::class)->pause('manual');
    $review = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk()
        ->assertJsonPath('can_proceed', true)->assertJsonPath('audience.eligible_count', 1)
        ->assertJsonPath('delivery.held', true)->assertJsonPath('delivery.reason', 'deliverability_paused')
        ->assertJsonPath('delivery.deliverability_reason', 'manual')->assertJsonPath('delivery.next_opening_at', null);
    $this->postJson($this->url.'/transition', [
        'action' => 'send', 'review_fingerprint' => $review->json('fingerprint'),
    ])->assertOk()->assertJsonPath('status', 'sending');
    $this->assertBroadcastSentCount(0);
    expect($this->broadcast->recipients()->value('status'))->toBe('pending');
});

it('shares configured holds and timezone between detail and review', function (?string $reason) {
    config([
        'email.send_window.timezone' => 'America/New_York',
        'email.send_window.categories' => ['marketing'],
        'email.send_window.shabbat' => false,
        'email.send_window.holidays' => false,
        'email.send_window.quiet_start' => 21,
        'email.send_window.quiet_end' => 8,
    ]);
    Carbon::setTestNow(Carbon::parse('2026-09-14 02:00:00', 'America/New_York'));
    if ($reason === null) {
        Carbon::setTestNow(Carbon::parse('2026-09-14 12:00:00', 'America/New_York'));
    } elseif ($reason === 'deliverability_paused') {
        app(EmailDeliverabilityGuard::class)->pause('manual');
    } elseif ($reason === 'broadcasts_disabled') {
        config(['email.broadcasts.enabled' => false]);
    }
    $review = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk();
    $detail = $this->getJson($this->url)->assertOk()
        ->assertJsonPath('delivery.reason', $reason)
        ->assertJsonPath('delivery.held', $reason !== null)
        ->assertJsonPath('delivery.timezone', 'America/New_York')
        ->assertJsonPath('delivery.broadcasts_enabled', $reason !== 'broadcasts_disabled')
        ->assertJsonPath('delivery.scheduler_last_success_at', null);
    expect($detail->json('delivery'))->toBe($review->json('delivery'));
    if ($reason === 'quiet_hours') {
        expect(Carbon::parse($detail->json('delivery.next_opening_at'))->toIso8601String())
            ->toBe('2026-09-14T08:00:00-04:00');
    } else {
        $detail->assertJsonPath('delivery.next_opening_at', null);
    }
    $this->assertBroadcastSentCount(0);
})->with([null, 'quiet_hours', 'deliverability_paused', 'broadcasts_disabled']);

it('polls an in-flight campaign without audience work or health writes', function () {
    $this->broadcast->update(['status' => 'sending', 'audience_locked_at' => now()]);
    $this->template->update(['content' => ['he' => 'malformed content must not be rendered by this poll']]);
    $this->mock(EmailAudiencePreview::class)->shouldNotReceive('forBroadcast', 'forFilter', 'materializedDigest');
    $this->mock(EmailAudienceResolver::class)->shouldNotReceive('resolve', 'matching', 'count', 'sample');
    $this->mock(EmailTemplateRenderer::class)->shouldNotReceive('render');
    $this->mock(EmailTemplateValidator::class)->shouldNotReceive('validate', 'validateContext');
    $this->mock(QueueWatchdog::class)->shouldNotReceive('sweep');
    $scheduler = $this->mock(SchedulerWatchdog::class);
    $lastSuccess = now()->subMinutes(10);
    $scheduler->shouldReceive('lastSuccessAt')->twice()
        ->with('formy:email:run-broadcasts')->andReturn($lastSuccess);
    $scheduler->shouldNotReceive('recordSuccess', 'sweep', 'report');
    $writes = [];
    DB::listen(function ($query) use (&$writes) {
        if (preg_match('/^\s*(insert|update|delete)/i', $query->sql)
            && preg_match('/email_broadcast|email_message|settings/', $query->sql)) {
            $writes[] = $query->sql;
        }
    });

    for ($poll = 0; $poll < 2; $poll++) {
        $this->getJson($this->url)->assertOk()
            ->assertJsonPath('data.status', 'sending')
            ->assertJsonPath('delivery.membership', 'locked')
            ->assertJsonPath('delivery.scheduler_last_success_at', $lastSuccess->toIso8601String())
            ->assertJsonPath('delivery.held', false);
    }
    expect($writes)->toBe([])
        ->and(EmailMessage::count())->toBe(0)
        ->and($this->broadcast->recipients()->count())->toBe(0)
        ->and($this->broadcast->fresh()->dispatch_snapshot)->toBeNull();
    $this->assertBroadcastSentCount(0);
});

it('uses the approved category but the live configured timezone when explaining an in-flight hold', function () {
    $this->broadcast->update([
        'status' => 'sending', 'audience_locked_at' => now(),
        'dispatch_snapshot' => ['template' => $this->template->only(['uuid', 'category'])],
    ]);
    $this->template->update(['category' => 'transactional']);
    config([
        'email.send_window.timezone' => 'Asia/Jerusalem',
        'email.send_window.categories' => ['marketing'],
        'email.send_window.shabbat' => false,
        'email.send_window.holidays' => false,
        'email.send_window.quiet_start' => 21,
        'email.send_window.quiet_end' => 8,
    ]);
    Carbon::setTestNow(Carbon::parse('2026-09-14 22:00:00', 'Asia/Jerusalem'));
    $this->getJson($this->url)->assertOk()
        ->assertJsonPath('delivery.reason', 'quiet_hours')
        ->assertJsonPath('delivery.timezone', 'Asia/Jerusalem')
        ->assertJsonPath('delivery.membership', 'locked')
        ->assertJsonPath('delivery.legacy_unpinned', false);
    $this->assertBroadcastSentCount(0);
});

it('does not approve disabled broadcasts or an empty eligible audience', function (string $blocker) {
    if ($blocker === 'broadcasts_disabled') {
        config(['email.broadcasts.enabled' => false]);
    } else {
        app(EmailConsentService::class)->setPreference($this->target, 'marketing', false);
    }
    $review = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk()->assertJsonPath('can_proceed', false);
    expect($review->json('blockers'))->toContain($blocker);
    $this->postJson($this->url.'/transition', [
        'action' => 'send', 'review_fingerprint' => $review->json('fingerprint'),
    ])->assertUnprocessable()->assertJsonPath('code', 'review_blocked');
    expect($this->broadcast->fresh()->dispatch_snapshot)->toBeNull()
        ->and($this->broadcast->recipients()->count())->toBe(0);
    $this->assertBroadcastSentCount(0);
})->with(['broadcasts_disabled', 'no_eligible_recipients']);

it('blocks malformed legacy content and unsupported render context without a server error', function (string $failure) {
    if ($failure === 'malformed') {
        $this->template->update(['content' => ['he' => 'not a locale object']]);
    } else {
        $this->template->update([
            'trigger_key' => 'form.created',
            'content' => ['he' => [
                'subject' => '{{ form.title }}',
                'blocks' => [['type' => 'paragraph', 'text' => '{{ unsubscribe_url }}']],
            ]],
        ]);
    }
    $review = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk()
        ->assertJsonPath('can_proceed', false)->assertJsonPath('preview', null);
    expect($review->json('blockers'))->toContain('template_unrenderable');
    $this->assertBroadcastSentCount(0);
})->with(['malformed', 'missing_context']);

it('blocks invalid sender configuration at review rather than attempting transport', function () {
    $this->template->update(['from_email' => 'invalid-address']);
    $review = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk()->assertJsonPath('can_proceed', false);
    expect($review->json('blockers'))->toContain('sender_invalid');
    $this->assertBroadcastSentCount(0);
});

it('uses the actual test recipients preference rather than the administrators', function () {
    $consent = app(EmailConsentService::class);
    $consent->setPreference($this->admin, 'marketing', false);
    app(EmailDeliverabilityGuard::class)->pause('manual');
    $this->postJson($this->url.'/test', ['email' => 'ACTUAL@example.test'])->assertOk()
        ->assertJsonPath('sent', true)->assertJsonPath('reason', null)->assertJsonPath('outcome', 'accepted');
    $consent->setPreference($this->target, 'marketing', false);
    $this->postJson($this->url.'/test', ['email' => 'actual@example.test'])->assertOk()
        ->assertJsonPath('sent', false)->assertJsonPath('reason', 'preference');
    $this->assertBroadcastSentCount(1);
    expect($this->broadcast->recipients()->count())->toBe(0)
        ->and(EmailMessage::whereNotNull('source_id')->count())->toBe(0);
});

it('classifies a late consent cancellation instead of calling it sent', function () {
    app(EmailConsentService::class)->setPreference($this->target, 'marketing', false);
    $this->partialMock(EmailConsentService::class, function ($mock) {
        $mock->shouldReceive('allows')->andReturn(true);
    });
    $this->postJson($this->url.'/test', ['email' => $this->target->email])->assertOk()
        ->assertJsonPath('sent', false)->assertJsonPath('reason', 'preference');
    expect(EmailMessage::sole()->status)->toBe('suppressed');
    $this->assertBroadcastSentCount(0);
});

it('retains the exact late consent outcome for a reviewed campaign recipient', function () {
    $this->partialMock(EmailConsentService::class, function ($mock) {
        $mock->shouldReceive('allows')->andReturn(true);
    });
    EmailMessage::created(function (EmailMessage $message) {
        if ($message->source_type === EmailBroadcast::class && (int) $message->source_id === $this->broadcast->id) {
            app(EmailConsentService::class)->setPreference($this->target, 'marketing', false);
        }
    });
    $this->reviewedBroadcastTransition($this->broadcast, 'send')->assertOk()
        ->assertJsonPath('sent_count', 0)->assertJsonPath('skipped_count', 1)->assertJsonPath('uncertain_count', 0);
    expect($this->broadcast->recipients()->value('skip_reason'))->toBe('preference')
        ->and(EmailMessage::sole()->status)->toBe('suppressed');
    $this->assertBroadcastSentCount(0);
});

it('holds an unconfirmed transport handoff for review without retrying it', function () {
    $transport = new class () extends ArrayTransport {
        public int $calls = 0;
        public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
        {
            $this->calls++;
            return null;
        }
    };
    Mail::mailer('array')->setSymfonyTransport($transport);
    $this->reviewedBroadcastTransition($this->broadcast, 'send')->assertOk()
        ->assertJsonPath('status', 'paused')->assertJsonPath('stopped_reason', 'acceptance_unknown')
        ->assertJsonPath('sent_count', 0)->assertJsonPath('uncertain_count', 1);
    app(EmailBroadcastDispatcher::class)->drain($this->broadcast->fresh());
    expect($transport->calls)->toBe(1);
    $this->getJson($this->url.'/recipients?status=uncertain')->assertOk()
        ->assertJsonPath('data.0.status', 'uncertain')->assertJsonPath('data.0.delivery_status', 'queued');
    $this->postJson($this->url.'/review', ['action' => 'resume'])->assertOk()
        ->assertJsonPath('can_proceed', false)->assertJsonPath('audience.excluded_by_reason.acceptance_unknown', 1);
});

it('reports an unconfirmed diagnostic rather than a successful test', function () {
    Mail::mailer('array')->setSymfonyTransport(new class () extends ArrayTransport {
        public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
        {
            return null;
        }
    });
    $this->postJson($this->url.'/test', ['email' => $this->target->email])->assertOk()
        ->assertJsonPath('sent', false)->assertJsonPath('outcome', 'uncertain')
        ->assertJsonPath('reason', 'no_transport_confirmation');
});

it('records proven acceptance even when the global ledger listener is disabled', function () {
    config(['email.ledger.enabled' => false]);
    $this->postJson($this->url.'/test', ['email' => $this->target->email])->assertOk()
        ->assertJsonPath('sent', true)->assertJsonPath('outcome', 'accepted');
    expect(EmailMessage::sole()->sent_at)->not->toBeNull();
    $this->assertBroadcastSentCount(1);
});

it('keeps an indeterminate in-flight outcome explicit even if the administrator stopped the campaign', function () {
    $broadcast = $this->broadcast;
    $dispatcher = app(EmailBroadcastDispatcher::class);
    Mail::mailer('array')->setSymfonyTransport(new class ($dispatcher, $broadcast) extends ArrayTransport {
        public function __construct(private EmailBroadcastDispatcher $dispatcher, private EmailBroadcast $broadcast)
        {
            parent::__construct();
        }
        public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
        {
            $this->dispatcher->stop($this->broadcast->fresh(), 'stopped_by_admin');
            throw new RuntimeException('No acceptance confirmation after handoff');
        }
    });
    $this->reviewedBroadcastTransition($broadcast, 'send')->assertOk()
        ->assertJsonPath('status', 'cancelled')->assertJsonPath('uncertain_count', 1)
        ->assertJsonPath('sent_count', 0)->assertJsonPath('skipped_count', 0);
    expect($broadcast->recipients()->value('status'))->toBe('uncertain');
});

it('settles stale claims according to evidence and never blindly retries a recorded attempt', function (string $evidence, string $expected) {
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->materialize($this->broadcast);
    $this->broadcast->update(['status' => 'sending']);
    $this->broadcast->recipients()->update(['status' => 'claimed', 'claimed_at' => now()->subHour()]);
    $message = EmailMessage::create([
        'template_key' => $this->template->key, 'category' => 'marketing', 'subject' => 'Recorded',
        'to_email' => $this->target->email, 'source_type' => EmailBroadcast::class,
        'source_id' => $this->broadcast->id, 'status' => $evidence,
        'suppression_reason' => $evidence === 'suppressed' ? 'unsubscribe' : null,
    ]);
    $dispatcher->drain($this->broadcast->fresh());
    expect($this->broadcast->recipients()->value('status'))->toBe($expected)
        ->and($this->broadcast->recipients()->value('email_message_id'))->toBe($message->id);
    $this->assertBroadcastSentCount(0);
})->with([
    ['queued', 'uncertain'], ['sending', 'uncertain'], ['suppressed', 'skipped'],
    ['failed', 'failed'], ['cancelled', 'skipped'], ['sent', 'sent'],
    ['delivered', 'sent'], ['bounced', 'sent'], ['complained', 'sent'],
]);

it('pauses newly recovered uncertainty before sending pending recipients and resumes only after review', function (string $evidence) {
    $pending = User::factory()->count(2)->create();
    $this->broadcast->update([
        'throttle_per_minute' => 1,
        'audience_filter' => ['all' => [['key' => 'user_ids', 'value' => [
            $this->target->id, ...$pending->modelKeys(),
        ]]]],
    ]);
    $transport = new class () extends ArrayTransport {
        public int $calls = 0;

        public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
        {
            $this->calls++;

            return parent::send($message, $envelope);
        }
    };
    Mail::mailer('array')->setSymfonyTransport($transport);
    $guard = app(EmailDeliverabilityGuard::class);
    $guard->pause('manual');
    $this->reviewedBroadcastTransition($this->broadcast, 'send')->assertOk();
    $guard->resume();
    $recipient = $this->broadcast->recipients()->where('user_id', $this->target->id)->firstOrFail();
    $recipient->update(['status' => 'claimed', 'claimed_at' => now()->subHour()]);
    $message = EmailMessage::create([
        'template_key' => $this->template->key, 'category' => 'marketing', 'subject' => 'Abandoned attempt',
        'user_id' => $this->target->id, 'to_email' => $this->target->email,
        'source_type' => EmailBroadcast::class, 'source_id' => $this->broadcast->id, 'status' => $evidence,
    ]);
    $dispatcher = app(EmailBroadcastDispatcher::class);

    $dispatcher->drain($this->broadcast->fresh());
    expect($transport->calls)->toBe(0)
        ->and($this->broadcast->fresh()->status)->toBe('paused')
        ->and($this->broadcast->fresh()->stopped_reason)->toBe('acceptance_unknown')
        ->and($this->broadcast->fresh()->paused_at)->not->toBeNull()
        ->and($this->broadcast->fresh()->uncertain_count)->toBe(1)
        ->and($this->broadcast->recipients()->where('status', 'pending')->count())->toBe(2)
        ->and($this->broadcast->recipients()->whereNotNull('claimed_at')->count())->toBe(0)
        ->and($recipient->fresh()->status)->toBe('uncertain')
        ->and($recipient->fresh()->email_message_id)->toBe($message->id);

    $dispatcher->tick();
    $this->postJson($this->url.'/transition', ['action' => 'resume'])
        ->assertUnprocessable()->assertJsonValidationErrors('review_fingerprint');
    expect($transport->calls)->toBe(0)
        ->and($this->broadcast->fresh()->status)->toBe('paused');
    $review = $this->postJson($this->url.'/review', ['action' => 'resume'])->assertOk()
        ->assertJsonPath('can_proceed', true)
        ->assertJsonPath('audience.matched_count', 3)
        ->assertJsonPath('audience.eligible_count', 2)
        ->assertJsonPath('audience.excluded_by_reason.acceptance_unknown', 1);
    $this->postJson($this->url.'/transition', [
        'action' => 'resume', 'review_fingerprint' => $review->json('fingerprint'),
    ])->assertOk()->assertJsonPath('status', 'sending')->assertJsonPath('stopped_reason', null);
    expect($transport->calls)->toBe(0);

    $dispatcher->drain($this->broadcast->fresh());
    expect($transport->calls)->toBe(1)
        ->and($this->broadcast->fresh()->status)->toBe('sending')
        ->and($this->broadcast->recipients()->where('status', 'pending')->count())->toBe(1);
    $dispatcher->drain($this->broadcast->fresh());
    expect($transport->calls)->toBe(2)
        ->and($this->broadcast->fresh()->status)->toBe('sent')
        ->and($this->broadcast->fresh()->stopped_reason)->toBeNull()
        ->and($this->broadcast->fresh()->sent_count)->toBe(2)
        ->and($this->broadcast->fresh()->uncertain_count)->toBe(1)
        ->and($recipient->fresh()->status)->toBe('uncertain')
        ->and($recipient->fresh()->email_message_id)->toBe($message->id)
        ->and(EmailMessage::where('source_id', $this->broadcast->id)->where('to_email', $this->target->email)->count())->toBe(1);
    $dispatcher->tick();
    $dispatcher->drain($this->broadcast->fresh());
    expect($transport->calls)->toBe(2);
})->with(['queued', 'sending']);

it('rolls back recovered uncertainty if its campaign pause cannot be persisted', function () {
    $pending = User::factory()->create();
    $this->broadcast->update([
        'audience_filter' => ['all' => [['key' => 'user_ids', 'value' => [$this->target->id, $pending->id]]]],
    ]);
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->materialize($this->broadcast);
    $this->broadcast->update(['status' => 'sending']);
    $recipient = $this->broadcast->recipients()->where('user_id', $this->target->id)->firstOrFail();
    $recipient->update(['status' => 'claimed', 'claimed_at' => now()->subHour()]);
    EmailMessage::create([
        'template_key' => $this->template->key, 'category' => 'marketing', 'subject' => 'Abandoned attempt',
        'to_email' => $this->target->email, 'source_type' => EmailBroadcast::class,
        'source_id' => $this->broadcast->id, 'status' => 'queued',
    ]);
    EmailBroadcast::saving(function (EmailBroadcast $broadcast) {
        if ($broadcast->id === $this->broadcast->id && $broadcast->stopped_reason === 'acceptance_unknown') {
            throw new RuntimeException('Could not persist recovery pause');
        }
    });

    expect(fn () => $dispatcher->drain($this->broadcast->fresh()))
        ->toThrow(RuntimeException::class, 'Could not persist recovery pause')
        ->and($recipient->fresh()->status)->toBe('claimed')
        ->and($recipient->fresh()->claimed_at)->not->toBeNull()
        ->and($recipient->fresh()->email_message_id)->toBeNull()
        ->and($this->broadcast->fresh()->status)->toBe('sending')
        ->and($this->broadcast->fresh()->uncertain_count)->toBe(0)
        ->and($this->broadcast->recipients()->where('status', 'pending')->count())->toBe(1);
    $this->assertBroadcastSentCount(0);
});

it('reports processed progress including uncertainty but excludes pending and claimed recipients', function (array $counts, int|float $progress, int $remaining) {
    foreach ($counts as $status => $count) {
        EmailBroadcastRecipient::factory()->count($count)->create([
            'email_broadcast_id' => $this->broadcast->id,
            'status' => $status,
            'claimed_at' => $status === 'claimed' ? now() : null,
        ]);
    }
    $this->broadcast->update([
        'total_recipients' => array_sum($counts), 'audience_locked_at' => now(), 'status' => 'paused',
    ]);
    $this->broadcast->refreshCounters();

    $this->getJson($this->url)->assertOk()
        ->assertJsonPath('data.progress', $progress)
        ->assertJsonPath('data.remaining', $remaining)
        ->assertJsonPath('data.sent_count', $counts['sent'] ?? 0)
        ->assertJsonPath('data.failed_count', $counts['failed'] ?? 0)
        ->assertJsonPath('data.skipped_count', $counts['skipped'] ?? 0)
        ->assertJsonPath('data.uncertain_count', $counts['uncertain'])
        ->assertJsonPath('data.total_recipients', array_sum($counts));
    expect($this->broadcast->pendingCount())->toBe($remaining);
    $this->assertBroadcastSentCount(0);
})->with([
    'fully processed with uncertainty' => [['sent' => 8, 'uncertain' => 2], 100, 0],
    'pending remains outstanding' => [['sent' => 8, 'uncertain' => 2, 'pending' => 2], 83.3, 2],
    'all outcomes and active claims' => [['sent' => 4, 'skipped' => 1, 'failed' => 1, 'uncertain' => 2, 'pending' => 1, 'claimed' => 1], 80, 2],
]);

it('separates confirmed delivery from accepted and excluded ledger rows', function () {
    foreach ([
        ['status' => 'sent', 'sent_at' => now()],
        ['status' => 'complained', 'sent_at' => now(), 'delivered_at' => now(), 'complained_at' => now(), 'first_opened_at' => now()],
        ['status' => 'suppressed'],
        ['status' => 'queued'],
    ] as $attributes) {
        EmailMessage::create($attributes + [
            'template_key' => $this->template->key, 'category' => 'marketing', 'subject' => 'Recorded',
            'to_email' => $this->target->email, 'source_type' => EmailBroadcast::class, 'source_id' => $this->broadcast->id,
        ]);
    }
    $this->getJson($this->url)->assertOk()->assertJsonPath('engagement.total', 4)
        ->assertJsonPath('engagement.accepted', 2)->assertJsonPath('engagement.attempted', 3)
        ->assertJsonPath('engagement.delivered', 1)->assertJsonPath('engagement.open_rate', 50)
        ->assertJsonPath('engagement.rate_denominator', 'accepted');
});

it('keeps legacy scheduled sends compatible without inventing a past approval', function () {
    $this->broadcast->update(['status' => 'scheduled', 'scheduled_at' => now()->subMinute()]);
    app(EmailBroadcastDispatcher::class)->tick();
    expect($this->broadcast->fresh()->status)->toBe('sent')
        ->and($this->broadcast->fresh()->dispatch_snapshot)->toBeNull();
    $this->getJson($this->url)->assertOk()->assertJsonPath('data.approved_at', null);
    $this->assertBroadcastSentCount(1);
});

it('pins only future legacy deliveries when an administrator genuinely reviews the remaining audience', function () {
    $second = User::factory()->create(['name' => 'Remaining Reader']);
    $this->broadcast->update([
        'throttle_per_minute' => 1,
        'audience_filter' => ['all' => [['key' => 'user_ids', 'value' => [$this->target->id, $second->id]]]],
    ]);
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->start($this->broadcast);
    $dispatcher->pause($this->broadcast->fresh());
    $startedAt = $this->broadcast->fresh()->started_at;
    Carbon::setTestNow(now()->addMinute());
    $review = $this->postJson($this->url.'/review', ['action' => 'resume'])->assertOk()
        ->assertJsonPath('delivery.legacy_unpinned', true)->assertJsonPath('audience.matched_count', 1)
        ->assertJsonPath('can_proceed', true);
    $this->postJson($this->url.'/transition', [
        'action' => 'resume', 'review_fingerprint' => $review->json('fingerprint'),
    ])->assertOk();
    $snapshot = $this->broadcast->fresh()->dispatch_snapshot;
    expect($snapshot['legacy_started'])->toBeTrue()
        ->and($snapshot['approved_by'])->toBe($this->admin->id)
        ->and(Carbon::parse($snapshot['approved_at'])->isAfter($startedAt))->toBeTrue();
    $dispatcher->drain($this->broadcast->fresh());
    $this->assertBroadcastSentCount(2);
});

it('blocks a sender on a domain Formy may not send from at review', function () {
    config(['email.allowed_sender_domains' => 'formy.co.il']);
    $this->template->update(['from_email' => 'billing@evil.example']);
    $review = $this->postJson($this->url.'/review', ['action' => 'send'])->assertOk()->assertJsonPath('can_proceed', false);
    expect($review->json('blockers'))->toContain('sender_domain_not_allowed');
    $this->assertBroadcastSentCount(0);
});
