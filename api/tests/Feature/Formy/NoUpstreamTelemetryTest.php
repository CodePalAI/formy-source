<?php

use App\Console\Kernel;
use App\Events\Forms\FormSubmitted;
use App\Events\Models\FormCreated;
use App\Events\Models\UserCreated;
use App\Events\Models\WorkspaceCreated;
use App\Enums\SettingsKey;
use App\Models\Setting;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Telemetry\SendTelemetryJob;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;

/*
 * Formy reports nothing to the upstream product's telemetry service
 * (telemetry.opnform.com). Production met every condition of the upstream
 * gate (production, self-hosted, not opted out), so this pins the removal on
 * the configuration that used to send: a self-hosted production instance.
 */

beforeEach(function () {
    config(['app.self_hosted' => true]);
    app()->detectEnvironment(fn () => 'production');
});

it('schedules no telemetry command and registers none', function () {
    $schedule = new Schedule();
    $kernel = app(Kernel::class);
    Closure::bind(fn (Schedule $schedule) => $this->schedule($schedule), $kernel, $kernel::class)($schedule);

    $commands = collect($schedule->events())->map(fn ($event) => (string) $event->command);

    expect($commands)->not->toBeEmpty()
        ->and($commands->filter(fn (string $command) => str_contains($command, 'telemetry'))->all())->toBe([])
        ->and(array_keys(Artisan::all()))->not->toContain('telemetry:ping', 'telemetry:initialize-instance');
});

it('queues no telemetry job for the lifecycle events that used to report', function () {
    Queue::fake();

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    event(new UserCreated(User::factory()->create()));
    event(new WorkspaceCreated(Workspace::factory()->create()));
    event(new FormCreated($form));
    event(new FormSubmitted($form, []));

    Queue::assertNotPushed(SendTelemetryJob::class);

    $listeners = collect(app('events')->getRawListeners())
        ->only([UserCreated::class, WorkspaceCreated::class, FormCreated::class, FormSubmitted::class])
        ->flatten()
        ->map(fn ($listener) => is_string($listener) ? $listener : (is_array($listener) ? implode('@', array_map(
            fn ($part) => is_object($part) ? $part::class : (string) $part,
            $listener,
        )) : (is_object($listener) ? $listener::class : '')));

    expect($listeners->filter(fn (string $listener) => str_contains($listener, 'Telemetry'))->all())->toBe([]);
});

it('sends nothing to the upstream telemetry host, even with a stored instance id', function () {
    Http::fake();
    // Production still holds the instance id an older release generated.
    Setting::set(SettingsKey::INSTANCE_ID, 'leftover-instance');

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    event(new FormSubmitted($form, []));
    // A job an older release queued before the rollout drains without sending.
    app()->call([new SendTelemetryJob('form_submission', []), 'handle']);

    Http::assertNotSent(fn ($request) => str_contains($request->url(), 'opnform.com'));
});

it('keeps the upstream telemetry endpoint and opt-out out of the codebase', function () {
    $roots = [app_path(), config_path(), base_path('routes'), base_path('bootstrap'), base_path('../docker')];
    $found = [];

    foreach ($roots as $root) {
        if (! is_dir($root)) {
            continue;
        }
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS)) as $file) {
            if (! $file->isFile() || str_starts_with($file->getPathname(), base_path('bootstrap/cache'))) {
                continue;
            }
            $contents = (string) file_get_contents($file->getPathname());
            foreach (['telemetry.opnform.com', 'OPNFORM_ANONYMOUS_TELEMETRY', 'telemetry:initialize-instance', 'telemetry:ping'] as $needle) {
                if (str_contains($contents, $needle)) {
                    $found[] = $file->getPathname().' contains '.$needle;
                }
            }
        }
    }

    expect($found)->toBe([])
        ->and(config('telemetry'))->toBeNull();
});
