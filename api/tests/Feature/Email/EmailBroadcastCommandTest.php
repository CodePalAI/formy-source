<?php

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailSegment;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Mail;

/**
 * The command surface an agent uses instead of the panel. Every case here is
 * about it refusing to do something irreversible without being told to.
 */
function broadcastJson(string $command): array
{
    Artisan::call($command);

    return json_decode(Artisan::output(), true) ?? [];
}

function broadcastTemplate(): EmailTemplate
{
    return EmailTemplate::factory()->create([
        'key' => 'marketing.cli',
        'category' => 'marketing',
        'status' => EmailTemplate::STATUS_ACTIVE,
        'default_locale' => 'he',
        'content' => ['he' => [
            'subject' => 'עדכון',
            'preheader' => '',
            'blocks' => [['type' => 'paragraph', 'text' => 'שלום.']],
        ]],
    ]);
}

it('lists broadcasts as JSON', function () {
    $template = broadcastTemplate();
    EmailBroadcast::factory()->create([
        'name' => 'קמפיין ראשון',
        'template_key' => $template->key,
    ]);

    $payload = broadcastJson('email:broadcasts list --json');

    expect($payload['broadcasts'])->toHaveCount(1)
        ->and($payload['broadcasts'][0]['name'])->toBe('קמפיין ראשון');
});

it('previews a segment audience without creating anything', function () {
    User::factory()->count(3)->create(['email_verified_at' => now()]);

    $segment = EmailSegment::factory()->create([
        'key' => 'cli.verified',
        'filter' => ['all' => [['key' => 'email_verified', 'value' => true]]],
    ]);

    $payload = broadcastJson('email:broadcasts preview '.$segment->key.' --json');

    expect($payload['count'])->toBeGreaterThanOrEqual(3)
        ->and($payload['sample'])->not->toBeEmpty()
        ->and(EmailBroadcast::query()->count())->toBe(0);
});

it('previews an audience file without querying it as a broadcast UUID', function () {
    User::factory()->create(['email_verified_at' => now()]);
    $path = storage_path('app/cli-preview-filter.json');
    File::put($path, json_encode(['all' => [['key' => 'email_verified', 'value' => true]]]));

    try {
        expect(Artisan::call('email:broadcasts', [
            'action' => 'preview',
            'target' => $path,
            '--json' => true,
        ]))->toBe(0);

        $payload = json_decode(Artisan::output(), true, flags: JSON_THROW_ON_ERROR);
        expect($payload['count'])->toBe(1)->and(EmailBroadcast::count())->toBe(0);
    } finally {
        File::delete($path);
    }
});

it('rejects a malformed broadcast UUID without a database error', function (string $action) {
    $this->artisan('email:broadcasts', ['action' => $action, 'target' => 'not-a-uuid'])
        ->expectsOutputToContain('No broadcast with uuid')
        ->assertFailed();
})->with(['show', 'send', 'pause', 'stop']);

it('creates a broadcast from a JSON document, as a draft', function () {
    $template = broadcastTemplate();
    $segment = EmailSegment::factory()->create([
        'key' => 'cli.everyone',
        'filter' => ['all' => []],
    ]);

    $path = storage_path('app/cli-broadcast.json');
    File::put($path, json_encode([
        'name' => 'קמפיין מהסוכן',
        'template_key' => $template->key,
        'segment_key' => $segment->key,
        'throttle_per_minute' => 30,
    ]));

    $payload = broadcastJson('email:broadcasts create '.$path.' --json');

    File::delete($path);

    expect($payload['ok'])->toBeTrue();

    $broadcast = EmailBroadcast::query()->first();

    // Created as a draft even though everything about it is valid: an agent
    // that can create and send in one step can send by accident.
    expect($broadcast->status)->toBe(EmailBroadcast::STATUS_DRAFT)
        ->and($broadcast->throttle_per_minute)->toBe(30)
        ->and($broadcast->email_segment_id)->toBe($segment->id);
});

it('names every problem with a document at once rather than one per run', function () {
    $path = storage_path('app/cli-bad.json');
    File::put($path, json_encode([
        'template_key' => 'marketing.does-not-exist',
        'audience_filter' => ['all' => [['key' => 'not_a_real_filter', 'value' => 1]]],
    ]));

    $payload = broadcastJson('email:broadcasts create '.$path.' --json');

    File::delete($path);

    expect($payload['ok'])->toBeFalse()
        ->and($payload['errors'])->toContain('missing "name"')
        ->and(collect($payload['errors'])->implode(' '))->toContain('marketing.does-not-exist')
        ->and(collect($payload['errors'])->implode(' '))->toContain('not_a_real_filter')
        ->and(EmailBroadcast::query()->count())->toBe(0);
});

it('refuses to send without an explicit confirmation', function () {
    Mail::fake();
    User::factory()->count(2)->create();
    $template = broadcastTemplate();

    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => $template->key,
        'status' => EmailBroadcast::STATUS_DRAFT,
        'audience_filter' => ['all' => []],
        'email_segment_id' => null,
    ]);

    $payload = broadcastJson('email:broadcasts send '.$broadcast->uuid.' --json');

    expect($payload['ok'])->toBeFalse()
        ->and($payload['would_send_to'])->toBeGreaterThanOrEqual(2);

    expect($broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_DRAFT);
    Mail::assertNothingSent();
});

it('refuses to send when the template is not active', function () {
    User::factory()->count(2)->create();
    $template = broadcastTemplate();
    $template->update(['status' => EmailTemplate::STATUS_DRAFT]);

    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => $template->key,
        'status' => EmailBroadcast::STATUS_DRAFT,
        'audience_filter' => ['all' => []],
        'email_segment_id' => null,
    ]);

    $payload = broadcastJson('email:broadcasts send '.$broadcast->uuid.' --confirm --json');

    expect($payload['ok'])->toBeFalse()
        ->and(collect($payload['errors'])->implode(' '))->toContain('not active');
});

it('refuses to send to an audience of nobody', function () {
    $template = broadcastTemplate();

    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => $template->key,
        'status' => EmailBroadcast::STATUS_DRAFT,
        'audience_filter' => ['all' => [['key' => 'email_verified', 'value' => true]]],
        'email_segment_id' => null,
    ]);

    $payload = broadcastJson('email:broadcasts send '.$broadcast->uuid.' --confirm --json');

    expect($payload['ok'])->toBeFalse()
        ->and(collect($payload['errors'])->implode(' '))->toContain('nobody');
});

it('sends when confirmed', function () {
    User::factory()->count(2)->create();
    $template = broadcastTemplate();

    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => $template->key,
        'status' => EmailBroadcast::STATUS_DRAFT,
        'audience_filter' => ['all' => []],
        'email_segment_id' => null,
    ]);

    $payload = broadcastJson('email:broadcasts send '.$broadcast->uuid.' --confirm --json');

    expect($payload['ok'])->toBeTrue()
        ->and($payload['total_recipients'])->toBeGreaterThanOrEqual(2);
});

it('reports the blockers on show, so a check is one call', function () {
    $template = broadcastTemplate();
    $template->update(['status' => EmailTemplate::STATUS_ARCHIVED]);

    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => $template->key,
        'status' => EmailBroadcast::STATUS_DRAFT,
        'audience_filter' => ['all' => []],
        'email_segment_id' => null,
    ]);

    $payload = broadcastJson('email:broadcasts show '.$broadcast->uuid.' --json');

    expect($payload['blockers'])->not->toBeEmpty()
        ->and($payload['uuid'])->toBe($broadcast->uuid);
});

it('rejects an unknown action instead of doing something surprising', function () {
    $this->artisan('email:broadcasts delete-everything')->assertExitCode(1);
});
