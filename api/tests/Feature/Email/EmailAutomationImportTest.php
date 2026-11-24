<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationStep;
use App\Service\Email\EmailConditionRegistry;
use App\Service\Email\EmailTriggerRegistry;

/**
 * The shipped automations are the ten journeys that replaced the Make.com
 * scenarios. A typo in one of these files is a customer who stops receiving
 * their dunning notice, and nothing else in the system would notice.
 */
function automationFiles(): array
{
    $dir = dirname(__DIR__, 3).'/database/email-automations';

    return collect(glob($dir.'/*.json'))
        ->mapWithKeys(fn ($path) => [basename($path, '.json') => $path])
        ->all();
}

it('ships an automation for every Make.com scenario that was retired', function () {
    // A containment check, not an inventory. The list this guards is the set of
    // scenarios that were switched off in Make.com and must have a replacement
    // here; journeys added later for other reasons are not its business, and
    // making it an exact match only means every future journey has to be
    // registered in two places.
    expect(array_keys(automationFiles()))->toContain(
        'onboarding.welcome',
        'onboarding.verify-nudge',
        'onboarding.no-form-nudge',
        'onboarding.first-form',
        'engagement.form-no-responses',
        'engagement.first-submission',
        'billing.past-due-immediate',
        'billing.past-due-day-3',
        'billing.past-due-day-7',
        'billing.payment-recovered',
    );
});

it('is valid JSON with a key matching its filename', function (string $path) {
    $document = json_decode(file_get_contents($path), true);

    expect($document)->toBeArray();
    expect($document['key'])->toBe(basename($path, '.json'));
})->with(automationFiles());

it('binds to a trigger that exists', function (string $path) {
    $document = json_decode(file_get_contents($path), true);

    expect(EmailTriggerRegistry::exists($document['trigger_event']))
        ->toBeTrue();

    foreach ($document['exit_events'] ?? [] as $exit) {
        expect(EmailTriggerRegistry::exists($exit))->toBeTrue();
    }
})->with(automationFiles());

it('uses only conditions the registry can evaluate', function (string $path) {
    $document = json_decode(file_get_contents($path), true);

    // Not every journey needs a condition — a welcome email has no premise to
    // re-check — so the collected list may legitimately be empty.
    $conditions = collect($document['steps'])->flatMap(fn ($step) => $step['conditions'] ?? []);
    expect($conditions->diff(EmailConditionRegistry::keys())->all())->toBe([]);

    foreach ($document['steps'] as $step) {
        foreach ($step['conditions'] ?? [] as $condition) {
            // An unknown condition fails closed, so this typo would present as
            // "the email just never arrives" with nothing in the logs to say why.
            expect(EmailConditionRegistry::exists($condition))->toBeTrue();
        }
    }
})->with(automationFiles());

it('has well-formed steps', function (string $path) {
    $document = json_decode(file_get_contents($path), true);

    expect($document['steps'])->not->toBeEmpty();

    $positions = [];

    foreach ($document['steps'] as $step) {
        expect($step['position'])->toBeInt();
        expect($positions)->not->toContain($step['position']);
        $positions[] = $step['position'];

        expect(EmailAutomationStep::TYPES)->toContain($step['type']);

        if ($step['type'] === 'send') {
            expect($step['template_key'])->toBeString()->not->toBeEmpty();
        }
    }
})->with(automationFiles());

it('ships as shadow or paused, never as active', function (string $path) {
    $document = json_decode(file_get_contents($path), true);

    // Deploying a journey straight into the active state means its first real
    // test is somebody's inbox. `paused` is the stricter option, for a journey
    // that ships dormant behind a switch and must not even simulate sends.
    expect($document['status'])->toBeIn([
        EmailAutomation::STATUS_SHADOW,
        EmailAutomation::STATUS_PAUSED,
    ]);
})->with(automationFiles());

it('references only templates that ship alongside it', function (string $path) {
    $document = json_decode(file_get_contents($path), true);
    $templateDir = dirname(__DIR__, 3).'/database/email-templates';

    foreach ($document['steps'] as $step) {
        if (($step['type'] ?? null) !== 'send') {
            continue;
        }

        expect(file_exists($templateDir.'/'.$step['template_key'].'.json'))->toBeTrue();
    }
})->with(automationFiles());

it('imports the whole shipped set cleanly', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();

    $declared = collect(automationFiles())
        ->map(fn (string $path) => json_decode(file_get_contents($path), true)['status'])
        ->countBy();

    expect(EmailAutomation::query()->count())->toBe(count(automationFiles()));
    expect(EmailAutomation::query()->where('status', EmailAutomation::STATUS_SHADOW)->count())
        ->toBe($declared[EmailAutomation::STATUS_SHADOW] ?? 0);
    expect(EmailAutomation::query()->where('status', EmailAutomation::STATUS_PAUSED)->count())
        ->toBe($declared[EmailAutomation::STATUS_PAUSED] ?? 0);
    expect(EmailAutomation::query()->where('is_system', true)->count())
        ->toBe(count(automationFiles()));
});

it('does not activate a journey that ships paused, even when asked to', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import', ['--activate' => true])->assertSuccessful();

    $dormant = collect(automationFiles())
        ->map(fn (string $path) => json_decode(file_get_contents($path), true))
        ->filter(fn (array $document) => ($document['status'] ?? null) === EmailAutomation::STATUS_PAUSED)
        ->pluck('key');

    expect($dormant)->not->toBeEmpty()
        ->and(EmailAutomation::query()->whereIn('key', $dormant)->pluck('status')->unique()->all())
        ->toBe([EmailAutomation::STATUS_PAUSED]);
});

it('is idempotent, so redeploying does not duplicate a journey', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();

    expect(EmailAutomation::query()->count())->toBe(count(automationFiles()));

    // And the steps are replaced, not appended to.
    $welcome = EmailAutomation::query()->where('key', 'onboarding.welcome')->first();
    expect($welcome->steps()->count())->toBe(1);
});

it('does not reactivate an automation an admin paused', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();

    $automation = EmailAutomation::query()->where('key', 'onboarding.welcome')->first();
    $automation->update(['status' => EmailAutomation::STATUS_PAUSED]);

    $this->artisan('email:automations:import')->assertSuccessful();

    expect($automation->fresh()->status)->toBe(EmailAutomation::STATUS_PAUSED);
});

it('does not demote an automation an admin promoted to active', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();

    $automation = EmailAutomation::query()->where('key', 'billing.past-due-day-3')->first();
    $automation->update(['status' => EmailAutomation::STATUS_ACTIVE]);

    $this->artisan('email:automations:import')->assertSuccessful();

    expect($automation->fresh()->status)->toBe(EmailAutomation::STATUS_ACTIVE);
});

it('refuses an automation whose template was never imported', function () {
    // Templates deliberately not imported first.
    $this->artisan('email:automations:import')->assertFailed();

    expect(EmailAutomation::query()->count())->toBe(0);
});

it('reports what it would do without writing anything', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import --dry-run')->assertSuccessful();

    expect(EmailAutomation::query()->count())->toBe(0);
});

it('splits the dunning ladder into three journeys with distinct filters', function () {
    $stages = collect(automationFiles())
        ->map(fn ($path) => json_decode(file_get_contents($path), true))
        ->filter(fn ($d) => $d['trigger_event'] === 'subscription.past_due')
        ->pluck('trigger_filters.stage');

    expect($stages->all())->toEqualCanonicalizing(['payment_failed', 'day_3', 'day_7']);
});

it('exits every dunning journey when the payment recovers', function () {
    collect(automationFiles())
        ->map(fn ($path) => json_decode(file_get_contents($path), true))
        ->filter(fn ($d) => $d['trigger_event'] === 'subscription.past_due')
        ->each(function ($document) {
            // The property Make.com could not express: paying on day 4 has to
            // cancel the day-7 chase that was already scheduled.
            expect($document['exit_events'])->toContain('subscription.payment_recovered');
        });
});

it('brings a deleted automation back instead of dying on the unique key', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();

    $automation = EmailAutomation::where('key', 'onboarding.welcome')->firstOrFail();
    $automation->update(['status' => EmailAutomation::STATUS_ACTIVE]);
    $automation->delete();

    // `key` is unique and soft deletes leave the row in place, so an importer
    // that only looks at live rows cannot ever restore a journey somebody
    // removed — it just fails on the index.
    $this->artisan('email:automations:import')->assertSuccessful();

    $restored = EmailAutomation::where('key', 'onboarding.welcome')->first();

    expect($restored)->not->toBeNull()
        ->and($restored->trashed())->toBeFalse()
        // Back in shadow, not back to active: the journey was gone long enough
        // for somebody to have deleted it, and resuming sends on the strength
        // of a decision nobody revisited is how a mistake becomes an incident.
        ->and($restored->status)->toBe(EmailAutomation::STATUS_SHADOW)
        ->and($restored->steps()->count())->toBeGreaterThan(0);
});

it('leaves a live automation the status an admin gave it', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();

    EmailAutomation::where('key', 'onboarding.welcome')->update(['status' => EmailAutomation::STATUS_ACTIVE]);

    $this->artisan('email:automations:import')->assertSuccessful();

    expect(EmailAutomation::where('key', 'onboarding.welcome')->first()->status)
        ->toBe(EmailAutomation::STATUS_ACTIVE);
});

it('leaves a journey an admin edited alone rather than reverting it', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();

    $automation = EmailAutomation::query()->where('key', 'onboarding.welcome')->first();
    $automation->update(['name' => 'ברוכים הבאים — גרסה שלנו']);
    $automation->forceFill(['customized_at' => now()])->save();
    $automation->steps()->delete();
    EmailAutomationStep::factory()->for($automation, 'automation')->create([
        'position' => 1,
        'type' => EmailAutomationStep::TYPE_WAIT,
        'wait_minutes' => 42,
    ]);

    $this->artisan('email:automations:import')
        ->expectsOutputToContain('skipped (edited in the admin panel)')
        ->assertSuccessful();

    $automation->refresh();

    expect($automation->name)->toBe('ברוכים הבאים — גרסה שלנו')
        ->and($automation->steps()->count())->toBe(1)
        ->and($automation->steps()->first()->wait_minutes)->toBe(42);
});

it('overwrites an edited journey when forced, and clears the marker', function () {
    $this->artisan('email:templates:import')->assertSuccessful();
    $this->artisan('email:automations:import')->assertSuccessful();

    $automation = EmailAutomation::query()->where('key', 'onboarding.welcome')->first();
    $original = $automation->name;
    $automation->update(['name' => 'שם אחר']);
    $automation->forceFill(['customized_at' => now()])->save();

    $this->artisan('email:automations:import', ['--force' => true])->assertSuccessful();

    $automation->refresh();

    expect($automation->name)->toBe($original)
        ->and($automation->customized_at)->toBeNull()
        ->and($automation->isCustomized())->toBeFalse();
});

it('does not treat an admin-authored journey as customized, since nothing imports it', function () {
    $automation = EmailAutomation::factory()->create([
        'key' => 'custom.journey',
        'is_system' => false,
    ]);
    $automation->forceFill(['customized_at' => now()])->save();

    expect($automation->fresh()->isCustomized())->toBeFalse();
});
