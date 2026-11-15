<?php

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailSegment;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailAudienceResolver;
use App\Service\Email\EmailBroadcastDispatcher;
use Tests\TestHelpers\EmailBroadcastTestHelpers;

uses(EmailBroadcastTestHelpers::class);

beforeEach(function () {
    $this->useBroadcastTransport();
    config()->set('email.send_window.categories', []);
    $admin = User::factory()->create(['email' => 'segment-admin@example.test']);
    config()->set('opnform.admin_emails', [$admin->email]);
    $this->actingAs($admin);
    $this->template = EmailTemplate::factory()->create(['status' => EmailTemplate::STATUS_ACTIVE]);
    $this->dispatcher = app(EmailBroadcastDispatcher::class);
});

it('keeps a restricted scheduled audience intact after an attempted segment deletion', function () {
    $user = User::factory()->create();
    $segment = EmailSegment::factory()->create([
        'filter' => ['all' => [['key' => 'user_ids', 'value' => [$user->id]]]],
    ]);
    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => $this->template->key,
        'email_segment_id' => $segment->id,
        'audience_filter' => null,
    ]);

    $this->reviewedBroadcastTransition($broadcast, 'schedule', [
        'scheduled_at' => now()->addMinute()->toIso8601String(),
    ])->assertOk();
    $this->deleteJson(route('admin.backoffice.email-segments.destroy', $segment->uuid))
        ->assertUnprocessable()->assertJsonValidationErrors('segment');

    $this->travel(2)->minutes();
    expect($this->dispatcher->tick()['released'])->toBe(1)
        ->and($broadcast->fresh()->email_segment_id)->toBe($segment->id)
        ->and($broadcast->recipients()->pluck('email')->all())->toBe([$user->email]);
    $this->assertBroadcastSentCount(1);
});

it('explains a protected audience deletion using the shipped Hebrew catalogue', function () {
    app()->setLocale('he');
    $segment = EmailSegment::factory()->create();
    EmailBroadcast::factory()->create(['email_segment_id' => $segment->id]);

    $this->deleteJson(route('admin.backoffice.email-segments.destroy', $segment->uuid))
        ->assertUnprocessable()->assertJsonPath(
            'errors.segment.0',
            'הקהל השמור משמש קמפיין שרשימת הנמענים שלו עדיין לא ננעלה. יש לשנות או למחוק את הקמפיין לפני מחיקת הקהל.',
        );
});

it('also protects an unmaterialized draft while allowing deletion after its audience is locked', function () {
    $segment = EmailSegment::factory()->create();
    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => $this->template->key,
        'email_segment_id' => $segment->id,
        'audience_filter' => null,
    ]);

    $this->deleteJson(route('admin.backoffice.email-segments.destroy', $segment->uuid))
        ->assertUnprocessable();

    $this->dispatcher->materialize($broadcast);
    $this->deleteJson(route('admin.backoffice.email-segments.destroy', $segment->uuid))->assertOk();
    $this->dispatcher->start($broadcast->fresh());

    expect($broadcast->fresh()->sent_count)->toBe(1);
    $this->assertBroadcastSentCount(1);
});

it('does not turn an FK-nulled scheduled segment into everybody', function () {
    $segment = EmailSegment::factory()->create();
    $broadcast = EmailBroadcast::factory()->scheduled(now()->subMinute())->create([
        'template_key' => $this->template->key,
        'email_segment_id' => $segment->id,
        'audience_filter' => null,
    ]);
    $broadcast->load('segment');
    $segment->delete();
    // SQLite's test configuration disables FKs; reproduce ON DELETE SET NULL.
    EmailBroadcast::query()->whereKey($broadcast->id)->update(['email_segment_id' => null]);

    expect($this->dispatcher->tick()['released'])->toBe(0)
        ->and($broadcast->recipients()->count())->toBe(0)
        ->and($broadcast->fresh()->audience_locked_at)->toBeNull();
    $this->assertBroadcastSentCount(0);
});

it('does not use a stale segment relation or an inline fallback after the segment disappears', function () {
    $segment = EmailSegment::factory()->create();
    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => $this->template->key,
        'email_segment_id' => $segment->id,
        'audience_filter' => ['all' => []],
    ]);
    $broadcast->load('segment');
    $segment->delete();

    expect($broadcast->audience())->toBe([])
        ->and(app(EmailAudienceResolver::class)->count($broadcast->audience()))->toBe(0)
        ->and($broadcast->recipients()->count())->toBe(0);
    $this->assertBroadcastSentCount(0);
});

it('refuses to release a persisted malformed filter instead of completing an empty or broadened send', function (array $filter) {
    $broadcast = EmailBroadcast::factory()->scheduled(now()->subMinute())->create([
        'template_key' => $this->template->key,
        'audience_filter' => $filter,
    ]);

    expect($this->dispatcher->tick()['released'])->toBe(0)
        ->and($broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SCHEDULED)
        ->and($broadcast->fresh()->audience_locked_at)->toBeNull()
        ->and($broadcast->recipients()->count())->toBe(0);
    $this->assertBroadcastSentCount(0);
})->with([
    'malformed clause' => [['all' => ['invalid']]],
    'unknown tier' => [['all' => [['key' => 'plan', 'value' => ['nonexistent-tier']]]]],
]);

it('keeps saved segments live until materialization and keeps the resulting recipient list immutable', function () {
    $original = User::factory()->create();
    $replacement = User::factory()->create();
    $segment = EmailSegment::factory()->create([
        'key' => 'restricted.saved',
        'filter' => ['all' => [['key' => 'user_ids', 'value' => [$original->id]]]],
    ]);
    $broadcast = EmailBroadcast::factory()->scheduled()->create([
        'template_key' => $this->template->key,
        'email_segment_id' => $segment->id,
        'audience_filter' => null,
    ]);
    $broadcast->load('segment');

    $this->putJson(route('admin.backoffice.email-segments.update', $segment->uuid), [
        'key' => $segment->key,
        'name' => 'Updated saved audience',
        'filter' => ['all' => [['key' => 'user_ids', 'value' => [$replacement->id]]]],
    ])->assertOk();

    $this->dispatcher->materialize($broadcast);
    $segment->update(['filter' => ['all' => []]]);
    $this->dispatcher->start($broadcast);

    expect($broadcast->recipients()->pluck('email')->all())->toBe([$replacement->email]);
    $this->assertBroadcastSentCount(1);
});
