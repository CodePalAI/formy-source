<?php

use App\Jobs\Marketing\SendMetaConversion;
use App\Mail\SalesContactRequestMail;
use App\Service\Marketing\MetaConversions;
use Illuminate\Contracts\Cache\Repository as CacheRepository;
use Illuminate\Http\UploadedFile;
use Illuminate\Mail\PendingMail;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

beforeEach(function () {
    Mail::fake();
    Queue::fake();
    Http::preventStrayRequests();
    Storage::fake('local');
    Config::set('services.meta_conversions.pixel_id', 'test-pixel');
    Config::set('services.meta_conversions.access_token', 'test-token');
    Config::set('formy.sales.recipient', 'sales@formy.test');
    Config::set('formy.sales.retry_enabled', true);
    Config::set('formy.sales.max_attachments', 5);
    Config::set('formy.sales.max_attachment_kb', 10240);
    Config::set('formy.sales.allowed_mime_types', [
        'application/pdf',
        'image/jpeg',
        'image/png',
        'text/plain',
    ]);
});

it('accepts a valid sales contact submission and queues the mail to the configured recipient', function () {
    $response = $this->postJson(route('sales.contact'), [
        'name' => 'דנה כהן',
        'email' => 'dana@example.com',
        'phone' => '050-1234567',
        'company' => 'Example Ltd.',
        'subject' => 'טופס הצטרפות',
        'message' => 'נשמח לבנות איתכם טופס הצטרפות עם חתימה דיגיטלית.',
        'website' => '',
    ]);

    $response->assertStatus(202);
    $response->assertJsonStructure([
        'message',
        'marketing_event' => ['name', 'id', 'data'],
    ]);
    $response->assertJsonPath('marketing_event.name', 'Lead');
    expect($response->json('marketing_event.id'))->toStartWith('lead:');
    expect($response->json('marketing_event.data'))->toBe([
        'content_name' => 'Unlimited sales inquiry',
        'content_category' => 'sales',
        'status' => 'submitted_inquiry',
    ]);

    Mail::assertQueued(SalesContactRequestMail::class, function ($mail) {
        return $mail->hasTo('sales@formy.test')
            && $mail->payload['email'] === 'dana@example.com'
            && $mail->payload['name'] === 'דנה כהן';
    });
});

it('falls back to ADMIN_EMAILS when no sales recipient is configured', function () {
    Config::set('formy.sales.recipient', null);
    Config::set('opnform.admin_emails', ['admin@formy.test']);

    $this->postJson(route('sales.contact'), [
        'name' => 'אבי לוי',
        'email' => 'avi@example.com',
        'phone' => '0521234567',
        'message' => 'פנייה בדיקה',
    ])->assertStatus(202);

    Mail::assertQueued(SalesContactRequestMail::class, fn ($mail) => $mail->hasTo('admin@formy.test'));
});

it('returns 503 when no recipient is configured at all', function () {
    Config::set('formy.sales.recipient', null);
    Config::set('opnform.admin_emails', []);

    $this->postJson(route('sales.contact'), [
        'name' => 'אבי לוי',
        'email' => 'avi@example.com',
        'phone' => '0521234567',
        'message' => 'פנייה בדיקה',
    ])->assertStatus(503);

    Mail::assertNothingQueued();
    Queue::assertNotPushed(SendMetaConversion::class);
});

it('rejects submissions that fill the honeypot', function () {
    $this->postJson(route('sales.contact'), [
        'name' => 'Bot',
        'email' => 'bot@example.com',
        'phone' => '1234567',
        'message' => 'spam spam spam',
        'website' => 'http://spam.example.com',
    ])->assertStatus(422);

    Mail::assertNothingQueued();
    Queue::assertNotPushed(SendMetaConversion::class);
});

it('rejects oversized or disallowed attachments', function () {
    $oversized = UploadedFile::fake()->create('huge.pdf', 11 * 1024, 'application/pdf');

    $this->postJson(route('sales.contact'), [
        'name' => 'דנה כהן',
        'email' => 'dana@example.com',
        'phone' => '0521234567',
        'message' => 'פנייה עם קובץ גדול מדי',
        'attachments' => [$oversized],
    ])->assertStatus(422);

    $disallowed = UploadedFile::fake()->create('shell.exe', 10, 'application/octet-stream');

    $this->postJson(route('sales.contact'), [
        'name' => 'דנה כהן',
        'email' => 'dana@example.com',
        'phone' => '0521234567',
        'message' => 'פנייה עם קובץ אסור',
        'attachments' => [$disallowed],
    ])->assertStatus(422);

    Mail::assertNothingQueued();
});

it('attaches valid uploaded files to the queued mail', function () {
    $pdf = UploadedFile::fake()->create('spec.pdf', 200, 'application/pdf');
    $img = UploadedFile::fake()->create('mock.png', 50, 'image/png');

    $this->postJson(route('sales.contact'), [
        'name' => 'דנה כהן',
        'email' => 'dana@example.com',
        'phone' => '0521234567',
        'message' => 'פנייה עם מסמכים',
        'attachments' => [$pdf, $img],
    ])->assertStatus(202);

    Mail::assertQueued(SalesContactRequestMail::class, function ($mail) {
        if (count($mail->attachmentsMeta) !== 2) {
            return false;
        }
        // Attachments must be addressable from the shared default disk: the
        // mailable is queued and delivered by a separate worker container.
        foreach ($mail->attachmentsMeta as $attachment) {
            if (($attachment['disk'] ?? null) !== config('filesystems.default')) {
                return false;
            }
            if (! Storage::disk($attachment['disk'])->exists($attachment['path'])) {
                return false;
            }
            if (str_starts_with($attachment['path'], '/')) {
                return false;
            }
        }
        $names = collect($mail->attachmentsMeta)->pluck('name')->all();
        return in_array('spec.pdf', $names, true) && in_array('mock.png', $names, true);
    });
});

it('validates required fields', function () {
    $response = $this->postJson(route('sales.contact'), [
        'name' => '',
        'email' => 'not-an-email',
        'phone' => '',
        'message' => 'x',
    ]);

    $response->assertStatus(422);
    $response->assertJsonValidationErrors(['name', 'email', 'phone', 'message']);
    Queue::assertNotPushed(SendMetaConversion::class);
});

it('matches the browser and server submission event without exporting inquiry content', function () {
    $response = $this->withHeader(MetaConversions::MARKETING_CONSENT_HEADER, 'granted')
        ->postJson(route('sales.contact'), [
            'name' => 'Synthetic Prospect',
            'email' => 'prospect@example.test',
            'phone' => '0501234567',
            'company' => 'Private Company',
            'subject' => 'Private subject',
            'message' => 'Private inquiry content https://private.example.test/document',
            'acquisition' => ['landing_page' => '/pricing'],
        ])->assertStatus(202);

    $event = $response->json('marketing_event');
    expect($event['id'])->toMatch('/^lead:[0-9a-f-]{36}$/');
    expect($event['data'])->toBe([
        'content_name' => 'Unlimited sales inquiry',
        'content_category' => 'sales',
        'status' => 'submitted_inquiry',
    ]);
    Queue::assertPushed(SendMetaConversion::class, 1);
    Queue::assertPushed(SendMetaConversion::class, function ($job) use ($event) {
        return $job->event['event_id'] === $event['id']
            && $job->event['event_name'] === $event['name']
            && $job->event['custom_data'] === $event['data'];
    });
    expect(json_encode($event, JSON_THROW_ON_ERROR))
        ->not->toContain('prospect@example.test', '0501234567', 'Synthetic Prospect', 'Private', 'private.example.test');
    Mail::assertQueued(SalesContactRequestMail::class, 1);
});

it('handles operational inquiries without treating payload consent as marketing consent', function (?string $consent) {
    if ($consent !== null) {
        $this->withHeader(MetaConversions::MARKETING_CONSENT_HEADER, $consent);
    }

    $this->postJson(route('sales.contact'), [
        'name' => 'Synthetic Prospect',
        'email' => 'prospect@example.test',
        'phone' => '0501234567',
        'message' => 'Please discuss our team requirements.',
        'acquisition' => ['marketing_consent' => true],
    ])->assertStatus(202);

    Mail::assertQueued(SalesContactRequestMail::class, 1);
    Queue::assertNotPushed(SendMetaConversion::class);
})->with([null, 'denied']);

it('does not report a submission event when mail cannot be queued', function () {
    $pending = Mockery::mock(PendingMail::class);
    Mail::shouldReceive('to')->once()->with(['sales@formy.test'])->andReturn($pending);
    $pending->shouldReceive('send')->once()->andThrow(new RuntimeException('Synthetic queue unavailable'));
    $this->withoutExceptionHandling();

    expect(fn () => $this->withHeader(MetaConversions::MARKETING_CONSENT_HEADER, 'granted')
        ->postJson(route('sales.contact'), [
            'name' => 'Synthetic Prospect',
            'email' => 'prospect@example.test',
            'phone' => '0501234567',
            'message' => 'Please discuss our team requirements.',
        ]))->toThrow(RuntimeException::class, 'Synthetic queue unavailable');

    Queue::assertNotPushed(SendMetaConversion::class);
});

it('preserves legacy repeated POST behavior for callers without a request ID', function () {
    $contact = [
        'name' => 'Synthetic Prospect',
        'email' => 'prospect@example.test',
        'phone' => '0501234567',
        'message' => 'Please discuss our team requirements.',
    ];

    $first = $this->postJson(route('sales.contact'), $contact)->assertStatus(202);
    $retry = $this->postJson(route('sales.contact'), $contact)->assertStatus(202);

    expect($first->json('marketing_event.id'))->not->toBe($retry->json('marketing_event.id'));
    Mail::assertQueued(SalesContactRequestMail::class, 2);
});

function replayableSalesContact(array $overrides = []): array
{
    return array_replace([
        'request_id' => (string) Str::uuid(),
        'name' => 'Synthetic Prospect',
        'email' => 'prospect@example.test',
        'phone' => '0501234567',
        'message' => 'Please discuss our team requirements.',
        'acquisition' => ['landing_page' => '/pricing', 'utm_source' => 'synthetic'],
    ], $overrides);
}

it('replays an accepted keyed inquiry without duplicating mail attachments or marketing', function () {
    $contact = replayableSalesContact([
        'attachments' => [UploadedFile::fake()->createWithContent('brief.txt', 'Synthetic private brief')],
    ]);
    $this->withHeader(MetaConversions::MARKETING_CONSENT_HEADER, 'granted');

    $first = $this->postJson(route('sales.contact'), $contact)->assertStatus(202);
    $contact['attachments'] = [UploadedFile::fake()->createWithContent('brief.txt', 'Synthetic private brief')];
    $retry = $this->postJson(route('sales.contact'), $contact)->assertStatus(202);

    expect($retry->json())->toBe($first->json());
    expect(Storage::disk('local')->allFiles('sales-contact'))->toHaveCount(1);
    Mail::assertQueued(SalesContactRequestMail::class, 1);
    Queue::assertPushed(SendMetaConversion::class, 1);
    expect(json_encode($retry->json(), JSON_THROW_ON_ERROR))->not->toContain($contact['request_id']);
});

it('replays operational inquiries without requiring marketing consent', function (?string $consent) {
    if ($consent !== null) {
        $this->withHeader(MetaConversions::MARKETING_CONSENT_HEADER, $consent);
    }
    $contact = replayableSalesContact();
    $first = $this->postJson(route('sales.contact'), $contact)->assertStatus(202);
    $retry = $this->postJson(route('sales.contact'), $contact)->assertStatus(202);

    expect($retry->json())->toBe($first->json());
    Mail::assertQueued(SalesContactRequestMail::class, 1);
    Queue::assertNotPushed(SendMetaConversion::class);
})->with([null, 'denied']);

it('rejects changed contact acquisition attachment or consent on an existing request ID', function (string $change) {
    $contact = replayableSalesContact([
        'attachments' => [UploadedFile::fake()->createWithContent('brief.txt', 'First private brief')],
    ]);
    $this->withHeader(MetaConversions::MARKETING_CONSENT_HEADER, 'granted')
        ->postJson(route('sales.contact'), $contact)->assertStatus(202);

    match ($change) {
        'identity' => $contact['email'] = 'different@example.test',
        'message' => $contact['message'] = 'A different private inquiry.',
        'acquisition' => $contact['acquisition']['utm_source'] = 'different',
        'attachment' => $contact['attachments'] = [UploadedFile::fake()->createWithContent('brief.txt', 'Other private brief')],
        'consent' => $this->withHeader(MetaConversions::MARKETING_CONSENT_HEADER, 'denied'),
    };

    $this->postJson(route('sales.contact'), $contact)
        ->assertStatus(409)->assertJsonPath('code', 'sales_retry_conflict')
        ->assertJsonMissingPath('marketing_event');
    Mail::assertQueued(SalesContactRequestMail::class, 1);
    Queue::assertPushed(SendMetaConversion::class, 1);
    expect(Storage::disk('local')->allFiles('sales-contact'))->toHaveCount(1);
})->with(['identity', 'message', 'acquisition', 'attachment', 'consent']);

it('does not link distinct request IDs merely because the prospect details match', function () {
    $contact = replayableSalesContact();
    $first = $this->postJson(route('sales.contact'), $contact)->assertStatus(202);
    $contact['request_id'] = (string) Str::uuid();
    $second = $this->postJson(route('sales.contact'), $contact)->assertStatus(202);

    expect($first->json('marketing_event.id'))->not->toBe($second->json('marketing_event.id'));
    Mail::assertQueued(SalesContactRequestMail::class, 2);
});

it('validates present request IDs rather than silently treating them as legacy calls', function ($id) {
    $this->postJson(route('sales.contact'), replayableSalesContact(['request_id' => $id]))
        ->assertStatus(422)->assertJsonValidationErrors('request_id');
    Mail::assertNothingQueued();
})->with([
    'invalid' => ['not-a-uuid'],
    'empty' => [''],
    'null' => [null],
    'array' => [['nested']],
]);

it('fails keyed calls closed when the replay kill switch is off', function () {
    config(['formy.sales.retry_enabled' => false]);
    $this->postJson(route('sales.contact'), replayableSalesContact())
        ->assertStatus(503)->assertJsonPath('code', 'sales_retry_unavailable');
    Mail::assertNothingQueued();

    $contact = replayableSalesContact();
    unset($contact['request_id']);
    $this->postJson(route('sales.contact'), $contact)->assertStatus(202);
    Mail::assertQueued(SalesContactRequestMail::class, 1);
});

it('does not reclaim an ambiguous mail handoff or delete potentially queued attachments', function () {
    $contact = replayableSalesContact([
        'attachments' => [UploadedFile::fake()->createWithContent('brief.txt', 'Synthetic private brief')],
    ]);
    $pending = Mockery::mock(PendingMail::class);
    Mail::shouldReceive('to')->once()->andReturn($pending);
    $pending->shouldReceive('send')->once()->andThrow(new RuntimeException('Synthetic acknowledgement lost'));
    $this->withoutExceptionHandling();
    expect(fn () => $this->postJson(route('sales.contact'), $contact))
        ->toThrow(RuntimeException::class, 'Synthetic acknowledgement lost');
    $this->withExceptionHandling();

    $this->postJson(route('sales.contact'), $contact)
        ->assertStatus(409)->assertJsonPath('code', 'sales_retry_pending')
        ->assertHeader('Retry-After')->assertJsonMissingPath('marketing_event');
    expect(Storage::disk('local')->allFiles('sales-contact'))->toHaveCount(1);
    Queue::assertNotPushed(SendMetaConversion::class);
});

it('does not dispatch a keyed inquiry if the cache cannot establish a claim', function () {
    $cache = Mockery::mock(CacheRepository::class);
    $cache->shouldReceive('add')->once()->andReturn(false);
    $cache->shouldReceive('get')->once()->andReturn(null);
    $this->app->instance(CacheRepository::class, $cache);

    $this->postJson(route('sales.contact'), replayableSalesContact())
        ->assertStatus(503)->assertJsonPath('code', 'sales_retry_unavailable');
    Mail::assertNothingQueued();
    Queue::assertNotPushed(SendMetaConversion::class);
});

it('surfaces a lost accepted receipt without retrying mail or removing its attachments', function () {
    $realCache = new \Illuminate\Cache\Repository(new \Illuminate\Cache\ArrayStore());
    $cache = Mockery::mock(CacheRepository::class);
    $cache->shouldReceive('add')->andReturnUsing(fn (...$args) => $realCache->add(...$args));
    $cache->shouldReceive('get')->andReturnUsing(fn (...$args) => $realCache->get(...$args));
    $cache->shouldReceive('put')->once()->andReturn(false);
    $this->app->instance(CacheRepository::class, $cache);
    $contact = replayableSalesContact([
        'attachments' => [UploadedFile::fake()->createWithContent('brief.txt', 'Synthetic private brief')],
    ]);

    $this->withHeader(MetaConversions::MARKETING_CONSENT_HEADER, 'granted');
    $this->postJson(route('sales.contact'), $contact)
        ->assertStatus(503)->assertJsonPath('code', 'sales_retry_uncertain')
        ->assertJsonMissingPath('marketing_event');
    $this->postJson(route('sales.contact'), $contact)
        ->assertStatus(409)->assertJsonPath('code', 'sales_retry_pending');

    Mail::assertQueued(SalesContactRequestMail::class, 1);
    Queue::assertPushed(SendMetaConversion::class, 1);
    expect(Storage::disk('local')->allFiles('sales-contact'))->toHaveCount(1);
});

it('cleans only this attempts buffered files when a later upload fails before mail', function () {
    $disk = Storage::disk('local');
    $disk->put('sales-contact/existing.txt', 'Previously queued attachment');
    $failingDisk = Mockery::mock(\Illuminate\Filesystem\FilesystemAdapter::class);
    $writes = 0;
    $failingDisk->shouldReceive('putFileAs')->twice()->andReturnUsing(function (...$args) use ($disk, &$writes) {
        return ++$writes === 2 ? false : $disk->putFileAs(...$args);
    });
    $failingDisk->shouldReceive('delete')->once()->andReturnUsing(fn ($paths) => $disk->delete($paths));
    Storage::shouldReceive('disk')->with('local')->andReturn($failingDisk);
    $contact = replayableSalesContact([
        'attachments' => [
            UploadedFile::fake()->createWithContent('first.txt', 'First upload'),
            UploadedFile::fake()->createWithContent('second.txt', 'Second upload'),
        ],
    ]);
    $this->withoutExceptionHandling();

    expect(fn () => $this->postJson(route('sales.contact'), $contact))
        ->toThrow(RuntimeException::class, 'Cannot buffer sales attachment.');
    expect($disk->allFiles('sales-contact'))->toBe(['sales-contact/existing.txt']);
    Mail::assertNothingQueued();
    Queue::assertNotPushed(SendMetaConversion::class);

    $this->withExceptionHandling();
    $this->postJson(route('sales.contact'), $contact)
        ->assertStatus(409)->assertJsonPath('code', 'sales_retry_pending');
});

it('keeps the contact limit separate from normal API traffic and each time window', function () {
    config(['app.env' => 'production']);
    $this->withMiddleware(ThrottleRequests::class);
    $server = ['REMOTE_ADDR' => '203.0.113.20'];

    // Ordinary marketing-page API calls must not consume the contact budget.
    for ($request = 0; $request < 6; $request++) {
        $this->withServerVariables($server)
            ->getJson('/content/feature-flags')
            ->assertSuccessful();
    }

    $submission = fn (int $index) => [
        'name' => 'דנה כהן',
        'email' => "dana+{$index}@example.com",
        'phone' => '0521234567',
        'message' => 'פנייה מהאתר לבדיקת מגבלת קצב.',
    ];

    for ($attempt = 0; $attempt < 5; $attempt++) {
        $this->withServerVariables($server)
            ->postJson(route('sales.contact'), $submission($attempt))
            ->assertStatus(202);
    }

    $this->withServerVariables($server)
        ->postJson(route('sales.contact'), $submission(5))
        ->assertStatus(429);
});

it('accepts a short callback request with only a name and a phone', function () {
    $this->postJson(route('sales.contact'), [
        'request_type' => 'callback',
        'source' => 'home_org_callback',
        'source_cta' => 'home_org_quote',
        'name' => 'מיכל לוי',
        'phone' => '050-7654321',
        'website' => '',
    ])->assertStatus(202)->assertJsonPath('marketing_event.name', 'Lead');

    Mail::assertQueued(SalesContactRequestMail::class, function (SalesContactRequestMail $mail) {
        $mail->build();
        $html = $mail->render();

        return $mail->hasTo('sales@formy.test')
            && $mail->payload['request_type'] === 'callback'
            && $mail->payload['source'] === 'home_org_callback'
            && $mail->payload['source_cta'] === 'home_org_quote'
            && ! array_key_exists('email', array_filter($mail->payload))
            && $mail->replyTo === []
            && str_contains($mail->subject, 'בקשה לשיחה חוזרת')
            && str_contains($html, 'home_org_callback')
            && str_contains($html, 'home_org_quote')
            && str_contains($html, '050-7654321');
    });
});

it('keeps an optional callback email as the reply address', function () {
    $this->postJson(route('sales.contact'), [
        'request_type' => 'callback',
        'source' => 'pricing_org_callback',
        'name' => 'מיכל לוי',
        'phone' => '0507654321',
        'email' => 'michal@example.com',
        'company' => 'עמותת דוגמה',
    ])->assertStatus(202);

    Mail::assertQueued(SalesContactRequestMail::class, function (SalesContactRequestMail $mail) {
        $mail->build();

        return $mail->hasReplyTo('michal@example.com')
            && $mail->payload['company'] === 'עמותת דוגמה'
            && $mail->payload['source'] === 'pricing_org_callback';
    });
});

it('still requires a phone and a name on a callback, and never files on it', function () {
    $this->postJson(route('sales.contact'), [
        'request_type' => 'callback',
        'name' => '',
        'phone' => '',
        'email' => 'not-an-email',
        'attachments' => [UploadedFile::fake()->createWithContent('brief.txt', 'x')],
    ])->assertStatus(422)->assertJsonValidationErrors(['name', 'phone', 'email', 'attachments']);

    Mail::assertNothingQueued();
    Queue::assertNotPushed(SendMetaConversion::class);
});

it('keeps email and message required on the detailed brief', function (?string $type) {
    $this->postJson(route('sales.contact'), array_filter([
        'request_type' => $type,
        'name' => 'דנה כהן',
        'phone' => '0521234567',
    ]))->assertStatus(422)->assertJsonValidationErrors(['email', 'message']);

    Mail::assertNothingQueued();
})->with([null, 'brief']);

it('rejects unknown request types and malformed source refs', function (array $override, string $field) {
    $this->postJson(route('sales.contact'), [
        'request_type' => 'callback',
        'name' => 'דנה כהן',
        'phone' => '0521234567',
        ...$override,
    ])->assertStatus(422)->assertJsonValidationErrors([$field]);
})->with([
    'type' => [['request_type' => 'demo'], 'request_type'],
    'source case' => [['source' => 'Home_Org'], 'source'],
    'source chars' => [['source' => 'home-org callback'], 'source'],
    'cta length' => [['source_cta' => str_repeat('a', 65)], 'source_cta'],
]);

it('treats a changed callback source as a different submission on the same request ID', function () {
    $contact = [
        'request_id' => (string) Str::uuid(),
        'request_type' => 'callback',
        'source' => 'home_org_callback',
        'name' => 'דנה כהן',
        'phone' => '0521234567',
    ];
    $this->postJson(route('sales.contact'), $contact)->assertStatus(202);
    $this->postJson(route('sales.contact'), [...$contact, 'source' => 'pricing_org_callback'])
        ->assertStatus(409)->assertJsonPath('code', 'sales_retry_conflict');
    Mail::assertQueued(SalesContactRequestMail::class, 1);
});
