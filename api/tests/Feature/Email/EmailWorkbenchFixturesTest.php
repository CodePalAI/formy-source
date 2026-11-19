<?php

use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailBroadcastRecipient;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailPreference;
use App\Models\Email\EmailTemplate;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use Database\Factories\FormFactory;
use Illuminate\Database\Connection;
use Illuminate\Mail\MailManager;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

require_once dirname(__DIR__, 4).'/scripts/email-workbench-fixtures.php';

function emailWorkbenchFixtureMessage(array $manifest, array $attributes = []): EmailMessage
{
    return EmailMessage::factory()->create(array_replace([
        'user_id' => $manifest['users']['eligible']['id'],
        'to_email' => $manifest['users']['eligible']['email'],
        'template_key' => 'e2e.'.$manifest['prefix'].'.cleanup',
        'provider' => 'log',
        'mailer' => 'log',
    ], $attributes));
}

beforeEach(function () {
    $this->originalCwd = getcwd();
    chdir(dirname(__DIR__, 4));
    $this->path = 'api/storage/app/email-workbench-test-'.bin2hex(random_bytes(8)).'.json';
    $this->fixtures = new EmailWorkbenchFixtures();
    Mail::fake();
    Notification::fake();
    Queue::fake();
});

afterEach(function () {
    if (is_file($this->path)) {
        unlink($this->path);
    }
    chdir($this->originalCwd);
});

it('creates independently specified cohorts without notifications or enrollment and retains model hooks', function () {
    config(['email.automations.enabled' => true, 'email.recovery.enabled' => true]);
    $manifest = $this->fixtures->create($this->path, 'opnform_codex_999');
    expect($this->fixtures->read($this->path))->toBe($manifest)
        ->and($manifest['users'])->toHaveCount(7)
        ->and($manifest['workspaces'])->toHaveCount(3)
        ->and($manifest['memberships'])->toHaveCount(4)
        ->and($manifest['forms'])->toHaveCount(3)
        ->and($manifest['preferences'])->toHaveCount(2);
    foreach ($manifest['forms'] as $form) {
        expect($form['slug'])->toStartWith($manifest['prefix'].'-');
    }
    expect(Str::isUuid($manifest['submissions'][0]['public_id']))->toBeTrue()
        ->and(FormSubmission::sole()->status)->toBe('partial')
        ->and(Form::count())->toBe(2)
        ->and(Form::withTrashed()->count())->toBe(3)
        ->and(User::find($manifest['users']['creator']['id'])->forms()->count())->toBe(1)
        ->and(User::find($manifest['users']['teammate']['id'])->forms()->count())->toBe(0)
        ->and(User::find($manifest['users']['deleted_form']['id'])->forms()->count())->toBe(0)
        ->and(User::find($manifest['users']['blocked']['id'])->blocked_at)->not->toBeNull()
        ->and(EmailPreference::where('subscribed', false)->pluck('topic')->all())->toBe(['lifecycle', 'marketing'])
        ->and($manifest['expected']['no_forms'])->toBe(array_map(
            fn ($key) => $manifest['users'][$key]['id'],
            ['eligible', 'opted_out', 'blocked', 'teammate', 'deleted_form'],
        ))
        ->and($manifest['expected']['eligible_no_forms'])->toBe(array_map(
            fn ($key) => $manifest['users'][$key]['id'],
            ['eligible', 'teammate', 'deleted_form'],
        ))
        ->and(EmailAutomationRun::count())->toBe(0)
        ->and(EmailMessage::count())->toBe(0)
        ->and(config('email.automations.enabled'))->toBeTrue()
        ->and(config('email.recovery.enabled'))->toBeTrue();
    Mail::assertNothingSent();
    Notification::assertNothingSent();
    Queue::assertNothingPushed();
});

it('never overwrites an existing manifest or creates rows when reservation fails', function () {
    file_put_contents($this->path, 'existing ownership record');
    expect(fn () => $this->fixtures->create($this->path, 'opnform_codex_999'))
        ->toThrow(RuntimeException::class, 'already exists')
        ->and(file_get_contents($this->path))->toBe('existing ownership record')
        ->and(User::count())->toBe(0);
});

it('cleans exactly recorded rows and keeps the immutable manifest and unrelated users', function () {
    $other = User::factory()->create(['email' => 'unrelated@example.test']);
    $otherWorkspace = $this->createUserWorkspace($other);
    $manifest = $this->fixtures->create($this->path, 'opnform_codex_999');
    $contents = file_get_contents($this->path);
    $counts = $this->fixtures->cleanup($manifest, 'opnform_codex_999');
    expect($counts)->toBe([
        'email_message_events' => 0, 'email_messages' => 0,
        'form_submissions' => 1, 'forms' => 3, 'email_preferences' => 2,
        'user_workspace' => 4, 'workspaces' => 3, 'users' => 7,
    ])->and(User::count())->toBe(1)
        ->and(Workspace::count())->toBe(1)
        ->and($other->fresh()->email)->toBe('unrelated@example.test')
        ->and($otherWorkspace->fresh())->not->toBeNull()
        ->and(file_get_contents($this->path))->toBe($contents)
        ->and(array_sum($this->fixtures->cleanup($manifest, 'opnform_codex_999')))->toBe(0);
});

it('cleans exact non-delivering ledger rows and events even after their test template is deleted', function () {
    $manifest = $this->fixtures->create($this->path, 'opnform_codex_999');
    $contents = file_get_contents($this->path);
    $message = emailWorkbenchFixtureMessage($manifest, ['mailer' => null]);
    $template = EmailTemplate::factory()->create(['key' => $message->template_key]);
    $template->forceDelete();
    $message->events()->create(['event_type' => 'sent', 'occurred_at' => now(), 'metadata' => ['mailer' => 'log']]);
    $resend = emailWorkbenchFixtureMessage($manifest, [
        'template_key' => $manifest['prefix'].'.resend',
        'metadata' => ['resend_of' => $message->uuid],
    ]);
    $resend->events()->create(['event_type' => 'sent', 'occurred_at' => now()]);
    emailWorkbenchFixtureMessage($manifest, [
        'template_key' => $manifest['prefix'].'-array',
        'provider' => 'array', 'mailer' => 'array',
    ]);
    $unrelated = EmailMessage::factory()->create([
        'to_email' => $manifest['prefix'].'.unrecorded@example.test',
        'template_key' => $message->template_key,
    ]);
    $unrelatedEvent = $unrelated->events()->create([
        'event_type' => 'sent', 'occurred_at' => now(), 'metadata' => ['provider' => 'ses'],
    ]);

    $counts = $this->fixtures->cleanup($manifest, 'opnform_codex_999');
    expect($counts['email_messages'])->toBe(3)
        ->and($counts['email_message_events'])->toBe(2)
        ->and($counts['users'])->toBe(7)
        ->and(EmailMessage::sole()->id)->toBe($unrelated->id)
        ->and(DB::table('email_message_events')->sole()->id)->toBe($unrelatedEvent->id)
        ->and(file_get_contents($this->path))->toBe($contents)
        ->and(array_sum($this->fixtures->cleanup($manifest, 'opnform_codex_999')))->toBe(0);
    Mail::assertNothingSent();
});

it('refuses every ledger ownership or transport mismatch without deleting otherwise safe rows', function (string $unsafe) {
    $manifest = $this->fixtures->create($this->path, 'opnform_codex_999');
    $contents = file_get_contents($this->path);
    $safe = emailWorkbenchFixtureMessage($manifest);
    $safe->events()->create(['event_type' => 'sent', 'occurred_at' => now()]);
    $attributes = match ($unsafe) {
        'wrong_user' => ['user_id' => $manifest['users']['teammate']['id']],
        'null_user' => ['user_id' => null],
        'real_address' => ['to_email' => 'unrelated@example.org'],
        'unrecorded_address' => ['to_email' => $manifest['prefix'].'.unrecorded@example.test'],
        'real_provider' => ['provider' => 'ses'],
        'unknown_provider' => ['provider' => 'custom'],
        'missing_provider' => ['provider' => null],
        'real_mailer' => ['mailer' => 'smtp'],
        'unknown_mailer' => ['mailer' => 'custom'],
        'non_test_template' => ['template_key' => 'system.welcome'],
        'missing_template' => ['template_key' => null],
        'prefix_lookalike' => ['template_key' => $manifest['prefix'].'unowned'],
        'empty_test_key' => ['template_key' => 'e2e.'],
        'empty_template_suffix' => ['template_key' => $manifest['prefix'].'.'],
        'unexpected_source' => ['source_type' => User::class, 'source_id' => $manifest['users']['eligible']['id']],
        'incomplete_source' => ['source_id' => 1],
        'extra_recipient' => ['metadata' => ['recipients' => ['bcc' => ['unrelated@example.org']]]],
        'metadata_provider' => ['metadata' => ['provider' => 'ses']],
        'metadata_mailer' => ['metadata' => ['mailer' => 'smtp']],
        'unowned_resend' => ['metadata' => ['resend_of' => (string) Str::uuid()]],
        'unknown_metadata' => ['metadata' => 'unknown'],
    };
    $unsafeMessage = emailWorkbenchFixtureMessage($manifest, $attributes);

    expect(fn () => $this->fixtures->cleanup($manifest, 'opnform_codex_999'))
        ->toThrow(EmailWorkbenchFixtureRefusal::class)
        ->and($safe->fresh())->not->toBeNull()
        ->and($unsafeMessage->fresh())->not->toBeNull()
        ->and(DB::table('email_message_events')->count())->toBe(1)
        ->and(User::count())->toBe(7)
        ->and(EmailPreference::count())->toBe(2)
        ->and(Form::withTrashed()->count())->toBe(3)
        ->and(file_get_contents($this->path))->toBe($contents);
    Mail::assertNothingSent();
})->with([
    'wrong_user', 'null_user', 'real_address', 'unrecorded_address',
    'real_provider', 'unknown_provider', 'missing_provider', 'real_mailer', 'unknown_mailer',
    'non_test_template', 'missing_template', 'prefix_lookalike', 'empty_test_key', 'empty_template_suffix',
    'unexpected_source', 'incomplete_source', 'extra_recipient',
    'metadata_provider', 'metadata_mailer', 'unowned_resend', 'unknown_metadata',
]);

it('requires live campaign, recipient and automation links to be explicitly removed first', function (string $link) {
    $manifest = $this->fixtures->create($this->path, 'opnform_codex_999');
    $message = emailWorkbenchFixtureMessage($manifest);
    $message->events()->create(['event_type' => 'sent', 'occurred_at' => now()]);
    if (in_array($link, ['broadcast', 'recipient', 'email_only_recipient'], true)) {
        $broadcast = EmailBroadcast::factory()->create(['template_key' => $message->template_key]);
        if ($link === 'broadcast') {
            $message->update(['source_type' => EmailBroadcast::class, 'source_id' => $broadcast->id]);
        } else {
            $recipient = EmailBroadcastRecipient::factory()->create([
                'email_broadcast_id' => $broadcast->id, 'user_id' => null,
                'email_message_id' => $link === 'recipient' ? $message->id : null,
                'email' => $link === 'recipient' ? 'unrelated@example.test' : $message->to_email,
            ]);
        }
    } else {
        $run = EmailAutomationRun::factory()->create([
            'user_id' => $link === 'automation' ? $message->user_id : null,
            'email' => $message->to_email,
        ]);
        if ($link === 'automation') {
            $message->update(['email_automation_run_id' => $run->id]);
        }
    }

    expect(fn () => $this->fixtures->cleanup($manifest, 'opnform_codex_999'))
        ->toThrow(EmailWorkbenchFixtureRefusal::class)
        ->and($message->fresh())->not->toBeNull()
        ->and(DB::table('email_message_events')->count())->toBe(1)
        ->and(User::whereIn('id', array_column($manifest['users'], 'id'))->count())->toBe(7);
    if (isset($broadcast)) {
        if (isset($recipient)) {
            $recipient->delete();
        }
        $broadcast->delete();
    } else {
        $automation = $run->automation;
        $message->update(['email_automation_run_id' => null]);
        $run->delete();
        $automation->forceDelete();
    }
    $counts = $this->fixtures->cleanup($manifest, 'opnform_codex_999');
    expect($counts['email_messages'])->toBe(1)
        ->and($counts['email_message_events'])->toBe(1)
        ->and($counts['users'])->toBe(7);
})->with(['broadcast', 'recipient', 'email_only_recipient', 'automation', 'email_only_automation']);

it('refuses provider or address evidence in an owned event before any cleanup', function (array $metadata) {
    $manifest = $this->fixtures->create($this->path, 'opnform_codex_999');
    $message = emailWorkbenchFixtureMessage($manifest);
    $message->events()->create(['event_type' => 'sent', 'occurred_at' => now(), 'metadata' => $metadata]);
    expect(fn () => $this->fixtures->cleanup($manifest, 'opnform_codex_999'))
        ->toThrow(EmailWorkbenchFixtureRefusal::class)
        ->and($message->fresh())->not->toBeNull()
        ->and(DB::table('email_message_events')->count())->toBe(1)
        ->and(User::count())->toBe(7);
})->with([
    'real provider' => [['provider' => 'ses']],
    'real mailer' => [['mailer' => 'smtp']],
    'additional address' => [['recipients' => ['to' => ['unrelated@example.org']]]],
]);

it('refuses incoming resend links from unowned messages or events', function (string $link) {
    $manifest = $this->fixtures->create($this->path, 'opnform_codex_999');
    $message = emailWorkbenchFixtureMessage($manifest);
    $unrelated = EmailMessage::factory()->create();
    if ($link === 'message') {
        $unrelated->update(['metadata' => ['resend_of' => $message->uuid]]);
    } else {
        $unrelated->events()->create([
            'event_type' => 'sent', 'occurred_at' => now(), 'metadata' => ['resend_of' => $message->uuid],
        ]);
    }
    expect(fn () => $this->fixtures->cleanup($manifest, 'opnform_codex_999'))
        ->toThrow(EmailWorkbenchFixtureRefusal::class, 'unowned email ledger record')
        ->and($message->fresh())->not->toBeNull()
        ->and($unrelated->fresh())->not->toBeNull()
        ->and(User::count())->toBe(7);
})->with(['message', 'event']);

it('refuses unexpected workspace members or content before deleting any owned records', function (string $extra) {
    $manifest = $this->fixtures->create($this->path, 'opnform_codex_999');
    $message = emailWorkbenchFixtureMessage($manifest);
    $event = $message->events()->create(['event_type' => 'sent', 'occurred_at' => now()]);
    $workspace = Workspace::find($manifest['workspaces']['creator']['id']);
    $creator = User::find($manifest['users']['creator']['id']);
    if ($extra === 'member') {
        $workspace->users()->attach(User::factory()->create()->id, ['role' => 'user']);
    } elseif ($extra === 'form') {
        FormFactory::new()->forWorkspace($workspace)->createdBy($creator)->withProperties([])->create(['title' => 'Unexpected content']);
    } elseif ($extra === 'submission') {
        Form::find($manifest['forms']['creator']['id'])->submissions()->create(['status' => 'completed', 'data' => []]);
    } else {
        Workspace::factory()->create()->users()->attach($creator->id, ['role' => 'user']);
    }
    expect(fn () => $this->fixtures->cleanup($manifest, 'opnform_codex_999'))
        ->toThrow(RuntimeException::class, 'Unexpected related records')
        ->and(User::whereIn('id', array_column($manifest['users'], 'id'))->count())->toBe(7)
        ->and(EmailPreference::count())->toBe(2)
        ->and(Form::withTrashed()->whereIn('id', array_column($manifest['forms'], 'id'))->count())->toBe(3)
        ->and($message->fresh())->not->toBeNull()
        ->and($event->fresh())->not->toBeNull();
})->with(['member', 'form', 'submission', 'external_membership']);

it('refuses changed identities or an incompatible ownership manifest', function (string $change) {
    $manifest = $this->fixtures->create($this->path, 'opnform_codex_999');
    if ($change === 'database') {
        $manifest['database'] = 'opnform_codex_998';
    } elseif ($change === 'prefix') {
        $manifest['prefix'] = 'email-workbench-'.str_repeat('0', 20);
    } elseif ($change === 'identity') {
        User::whereKey($manifest['users']['eligible']['id'])->update(['email' => 'changed@example.test']);
    } elseif ($change === 'marker') {
        DB::table('workspaces')->where('id', $manifest['workspaces']['creator']['id'])->update(['settings' => '{}']);
    } else {
        array_pop($manifest['memberships']);
    }
    expect(fn () => $this->fixtures->cleanup($manifest, 'opnform_codex_999'))
        ->toThrow(RuntimeException::class)
        ->and(User::count())->toBe(7)
        ->and(Form::withTrashed()->count())->toBe(3);
})->with(['database', 'prefix', 'identity', 'marker', 'incomplete']);

it('refuses the test environment before any database or transport operation', function () {
    expect(fn () => EmailWorkbenchFixtures::assertSafeEnvironment())
        ->toThrow(RuntimeException::class, 'APP_ENV=codex');
});

it('checks the actual transport and connected database rather than trusting a mailer label', function (bool $logTransport) {
    app()->detectEnvironment(fn () => 'codex');
    config([
        'app.env' => 'codex',
        'mail.default' => 'fixture',
        'mail.mailers.fixture' => ['transport' => $logTransport ? 'log' : 'array', 'channel' => 'null'],
    ]);
    Mail::swap(new MailManager(app()));
    $connection = Mockery::mock(Connection::class);
    $connection->shouldReceive('getDatabaseName')->andReturn('opnform_codex_999');
    $connection->shouldReceive('getDriverName')->andReturn('pgsql');
    DB::shouldReceive('connection')->once()->andReturn($connection);
    if ($logTransport) {
        $connection->shouldReceive('scalar')->once()->with('select current_database()')->andReturn('different_database');
        expect(fn () => EmailWorkbenchFixtures::assertSafeEnvironment())
            ->toThrow(RuntimeException::class, 'connected database');
    } else {
        $connection->shouldNotReceive('scalar');
        expect(fn () => EmailWorkbenchFixtures::assertSafeEnvironment())
            ->toThrow(RuntimeException::class, 'LogTransport');
    }
})->with([false, true]);

it('rejects manifest paths outside the checkout and symlink files', function () {
    expect(fn () => EmailWorkbenchFixtures::manifestPath('../outside.json'))
        ->toThrow(RuntimeException::class, 'inside this checkout');
    $target = 'api/storage/app/email-workbench-target-'.bin2hex(random_bytes(8)).'.json';
    file_put_contents($target, '{}');
    try {
        symlink(basename($target), $this->path);
        expect(fn () => EmailWorkbenchFixtures::manifestPath($this->path))
            ->toThrow(RuntimeException::class, 'not a symlink');
    } finally {
        unlink($this->path);
        unlink($target);
    }
});
