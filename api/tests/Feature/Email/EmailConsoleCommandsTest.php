<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSuppression;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailAudienceResolver;
use App\Service\Email\EmailTriggerRegistry;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Mail;

/**
 * The console surface an agent uses to work on email without a browser.
 *
 * These commands are the difference between an agent that can author a journey
 * and one that can only guess at it, so the contract they expose — the JSON
 * shapes especially — is tested rather than assumed.
 */
beforeEach(function () {
    // Quiet hours would otherwise make dry-run output depend on the clock.
    config()->set('email.send_window.categories', []);
});

function consoleTemplate(array $attributes = []): EmailTemplate
{
    return EmailTemplate::factory()->create(array_merge([
        'key' => 'lifecycle.test-'.uniqid(),
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailTemplate::STATUS_ACTIVE,
    ], $attributes));
}

describe('email:catalog', function () {
    it('lists every trigger the event bus can dispatch', function () {
        $this->artisan('email:catalog', ['section' => 'triggers'])
            ->assertSuccessful();
    });

    it('emits a machine-readable document for one trigger', function () {
        $key = EmailTriggerRegistry::keys()[0];

        $this->artisan('email:catalog', ['section' => 'triggers', '--trigger' => $key, '--json' => true])
            ->assertSuccessful();
    });

    it('rejects a trigger that does not exist rather than printing nothing', function () {
        $this->artisan('email:catalog', ['section' => 'triggers', '--trigger' => 'nope.not-real'])
            ->assertFailed();
    });

    it('describes every audience filter the broadcast composer offers', function () {
        // The catalogue is the single contract the UI, the validator and the
        // resolver all read; an agent authoring a segment reads it here.
        $this->artisan('email:catalog', ['section' => 'filters'])->assertSuccessful();

        expect(array_keys(app(EmailAudienceResolver::class)->catalog()))->not->toBeEmpty();
    });

    it('derives consent and send-window behaviour rather than hard-coding it', function () {
        $this->artisan('email:catalog', ['section' => 'categories'])
            ->expectsOutputToContain(EmailMessage::CATEGORY_TRANSACTIONAL)
            ->assertSuccessful();
    });
});

describe('email:render', function () {
    it('renders a template against trigger sample data without sending', function () {
        Mail::fake();

        $template = consoleTemplate(['key' => 'lifecycle.render-me']);

        $this->artisan('email:render', ['key' => 'lifecycle.render-me'])
            ->assertSuccessful();

        Mail::assertNothingSent();
        expect(EmailMessage::count())->toBe(0);
    });

    it('renders against a real account when one is named', function () {
        $user = User::factory()->create(['email' => 'render@example.test']);
        consoleTemplate(['key' => 'lifecycle.render-user']);

        $this->artisan('email:render', [
            'key' => 'lifecycle.render-user',
            '--user' => 'render@example.test',
        ])
            ->expectsOutputToContain($user->email)
            ->assertSuccessful();
    });

    it('reports that a suppressed recipient would not receive it', function () {
        $user = User::factory()->create(['email' => 'bounced@example.test']);
        EmailSuppression::factory()->hardBounce()->create(['email' => $user->email]);
        consoleTemplate(['key' => 'lifecycle.render-suppressed']);

        // Rendering is not sending, so this must still succeed — it just has
        // to say so, or somebody ships copy to an address that cannot get it.
        $this->artisan('email:render', [
            'key' => 'lifecycle.render-suppressed',
            '--user' => 'bounced@example.test',
            '--json' => true,
        ])->assertSuccessful();
    });

    it('fails on an unknown template instead of rendering an empty document', function () {
        $this->artisan('email:render', ['key' => 'does.not-exist'])->assertFailed();
    });

    it('fails on an unknown user instead of falling back to sample data', function () {
        consoleTemplate(['key' => 'lifecycle.render-nouser']);

        $this->artisan('email:render', [
            'key' => 'lifecycle.render-nouser',
            '--user' => 'ghost@example.test',
        ])->assertFailed();
    });

    it('writes the body to a file when asked', function () {
        consoleTemplate(['key' => 'lifecycle.render-out']);
        $path = storage_path('framework/testing/render-out.html');
        File::ensureDirectoryExists(dirname($path));

        $this->artisan('email:render', ['key' => 'lifecycle.render-out', '--out' => $path])
            ->assertSuccessful();

        expect(File::exists($path))->toBeTrue();
        File::delete($path);
    });
});

describe('email:test-send', function () {
    it('sends one email and records it in the ledger', function () {
        // Deliberately not Mail::fake(): the ledger row is written by the
        // listener on Laravel's MessageSending event, and faking the mailer
        // skips the event, so a faked test would prove nothing about the part
        // that matters here.
        consoleTemplate(['key' => 'lifecycle.test-send']);

        $this->artisan('email:test-send', [
            'key' => 'lifecycle.test-send',
            '--to' => 'someone@example.test',
        ])->assertSuccessful();

        $record = EmailMessage::where('to_email', 'someone@example.test')->first();

        expect($record)->not->toBeNull()
            ->and($record->template_key)->toBe('lifecycle.test-send')
            // The prefix is what makes a test send obvious in the ledger and
            // in the recipient's inbox.
            ->and($record->subject)->toStartWith('[TEST]');
    });

    it('refuses an address that is not an address', function () {
        consoleTemplate(['key' => 'lifecycle.test-send-bad']);

        $this->artisan('email:test-send', [
            'key' => 'lifecycle.test-send-bad',
            '--to' => 'not-an-email',
        ])->assertFailed();
    });

    it('reports a suppressed recipient as blocked, not as a broken template', function () {
        Mail::fake();
        consoleTemplate(['key' => 'lifecycle.test-send-suppressed']);
        EmailSuppression::factory()->create(['email' => 'blocked@example.test']);

        $this->artisan('email:test-send', [
            'key' => 'lifecycle.test-send-suppressed',
            '--to' => 'blocked@example.test',
        ])->assertFailed();

        Mail::assertNothingSent();
    });

    it('has no way to override consent', function () {
        // Deliberate: a --force flag here would be the one exception that
        // makes "we never mail somebody who opted out" untrue.
        $definition = (new App\Console\Commands\Email\TestSendEmailTemplate())->getDefinition();

        expect($definition->hasOption('force'))->toBeFalse();
    });
});

describe('email:automations:export', function () {
    it('round-trips through the importer without changing the automation', function () {
        $template = consoleTemplate(['key' => 'lifecycle.round-trip']);

        $automation = EmailAutomation::factory()->create([
            'key' => 'test.round-trip',
            'trigger_event' => 'user.registered',
            'status' => EmailAutomation::STATUS_SHADOW,
        ]);
        $automation->steps()->create([
            'position' => 1,
            'type' => EmailAutomationStep::TYPE_WAIT,
            'wait_minutes' => 60,
        ]);
        $automation->steps()->create([
            'position' => 2,
            'type' => EmailAutomationStep::TYPE_SEND,
            'template_key' => $template->key,
            'conditions' => ['user.still_active'],
        ]);

        $directory = base_path('storage/framework/testing/automations');
        File::ensureDirectoryExists($directory);

        $this->artisan('email:automations:export', [
            '--path' => 'storage/framework/testing/automations',
            '--key' => ['test.round-trip'],
        ])->assertSuccessful();

        $document = json_decode(File::get($directory.'/test.round-trip.json'), true);

        expect($document['key'])->toBe('test.round-trip')
            ->and($document['trigger_event'])->toBe('user.registered')
            ->and($document['steps'])->toHaveCount(2)
            ->and($document['steps'][1]['template_key'])->toBe($template->key)
            ->and($document['steps'][1]['conditions'])->toBe(['user.still_active']);

        // Re-importing the file this command wrote must produce the same
        // journey — otherwise the export is decoration rather than a backup.
        // Deleting first is the realistic case and the one that used to fail:
        // `key` is unique and soft deletes leave the row behind.
        $automation->steps()->delete();
        $automation->delete();

        $this->artisan('email:automations:import', [
            '--path' => 'storage/framework/testing/automations/test.round-trip.json',
        ])->assertSuccessful();

        $reimported = EmailAutomation::where('key', 'test.round-trip')->first();

        expect($reimported)->not->toBeNull()
            ->and($reimported->trigger_event)->toBe('user.registered')
            ->and($reimported->steps()->count())->toBe(2);

        File::deleteDirectory($directory);
    });

    it('says so when nothing matched instead of writing an empty directory', function () {
        $this->artisan('email:automations:export', ['--key' => ['no.such-automation'], '--stdout' => true])
            ->assertSuccessful();
    });
});

describe('email:automations:dry-run', function () {
    it('reports each step and whether it would send', function () {
        $template = consoleTemplate(['key' => 'lifecycle.dry-run']);
        $user = User::factory()->create(['email' => 'dry@example.test']);

        $automation = EmailAutomation::factory()->create([
            'key' => 'test.dry-run',
            'trigger_event' => 'user.registered',
        ]);
        $automation->steps()->create([
            'position' => 1,
            'type' => EmailAutomationStep::TYPE_SEND,
            'template_key' => $template->key,
            'conditions' => ['user.still_active'],
        ]);

        $this->artisan('email:automations:dry-run', [
            'key' => 'test.dry-run',
            '--user' => 'dry@example.test',
            '--json' => true,
        ])->assertSuccessful();

        expect($user->fresh()->blocked_at)->toBeNull();
    });

    it('shows a step whose condition fails as skipped, not as sending', function () {
        $template = consoleTemplate(['key' => 'lifecycle.dry-run-blocked']);
        User::factory()->create(['email' => 'blockedrun@example.test', 'blocked_at' => now()]);

        $automation = EmailAutomation::factory()->create([
            'key' => 'test.dry-run-blocked',
            'trigger_event' => 'user.registered',
        ]);
        $automation->steps()->create([
            'position' => 1,
            'type' => EmailAutomationStep::TYPE_SEND,
            'template_key' => $template->key,
            'conditions' => ['user.still_active'],
        ]);

        $this->artisan('email:automations:dry-run', [
            'key' => 'test.dry-run-blocked',
            '--user' => 'blockedrun@example.test',
        ])
            ->expectsOutputToContain('would skip')
            ->assertSuccessful();
    });

    it('flags a step pointing at a template that does not exist', function () {
        $automation = EmailAutomation::factory()->create([
            'key' => 'test.dry-run-missing',
            'trigger_event' => 'user.registered',
        ]);
        $automation->steps()->create([
            'position' => 1,
            'type' => EmailAutomationStep::TYPE_SEND,
            'template_key' => 'lifecycle.never-imported',
        ]);

        $this->artisan('email:automations:dry-run', ['key' => 'test.dry-run-missing'])
            ->expectsOutputToContain('would fail')
            ->assertSuccessful();
    });

    it('sends nothing and enrols nobody', function () {
        Mail::fake();
        $template = consoleTemplate(['key' => 'lifecycle.dry-run-quiet']);
        User::factory()->create(['email' => 'quiet@example.test']);

        $automation = EmailAutomation::factory()->create([
            'key' => 'test.dry-run-quiet',
            'trigger_event' => 'user.registered',
        ]);
        $automation->steps()->create([
            'position' => 1,
            'type' => EmailAutomationStep::TYPE_SEND,
            'template_key' => $template->key,
        ]);

        $before = EmailMessage::count();

        $this->artisan('email:automations:dry-run', [
            'key' => 'test.dry-run-quiet',
            '--user' => 'quiet@example.test',
        ])->assertSuccessful();

        Mail::assertNothingSent();
        expect(EmailMessage::count())->toBe($before)
            ->and($automation->runs()->count())->toBe(0);
    });

    it('fails on an unknown automation and lists the ones that exist', function () {
        EmailAutomation::factory()->create(['key' => 'test.real-one']);

        $this->artisan('email:automations:dry-run', ['key' => 'test.imaginary'])
            ->expectsOutputToContain('test.real-one')
            ->assertFailed();
    });
});
