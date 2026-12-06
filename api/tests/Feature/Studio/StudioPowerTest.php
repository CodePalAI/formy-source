<?php

use App\Console\Kernel;
use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\StudioEngineGate;
use App\Jobs\Review\RunProposalReview;
use App\Listeners\Studio\WakeStudioForQueuedJob;
use App\Models\AdminAuditLog;
use App\Models\Studio\StudioDocument;
use App\Models\User;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\StudioStartingException;
use App\Service\Studio\Power\Capacity\StudioCapacityFactory;
use App\Service\Studio\Power\EngineCalls;
use App\Service\Studio\Power\StudioPower;
use App\Service\Studio\Power\StudioPowerMode;
use App\Service\Studio\Power\StudioPowerSettings;
use Carbon\CarbonImmutable;
use Illuminate\Bus\Batchable;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Contracts\Queue\Job;
use Illuminate\Http\UploadedFile;
use Illuminate\Queue\Events\JobQueued;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\MaxAttemptsExceededException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\FakeStudioCapacity;
use Tests\Helpers\StudioFakes;

/*
 * Document Studio's power switch (App\Service\Studio\Power): the setting,
 * the admin screen, Studio paused for customers, waking, the job gate, the
 * engine client's "starting", crash counting and the controller's tick.
 * ECS is FakeStudioCapacity; the decisions themselves are covered in
 * tests/Unit/Service/Studio/Power/StudioPowerPolicyTest.php.
 */

beforeEach(function () {
    StudioFakes::configure();
});

function studioPowerMode(StudioPowerMode $mode): void
{
    app(StudioPowerSettings::class)->update($mode, null, null);
}

/** Saturday 24.10.2026, 03:00 in Israel: outside business hours. */
function studioPowerNight(): void
{
    test()->travelTo(CarbonImmutable::parse('2026-10-24 00:00:00', 'UTC'));
}

/** What the controller last saw running, as if it had just looked. */
function studioPowerSaw(int $engines, int $workers): void
{
    StudioPower::cache()->put(StudioPower::STATE_KEY, [
        'engines' => ['desired' => $engines, 'running' => $engines, 'pending' => 0],
        'workers' => ['desired' => $workers, 'running' => $workers, 'pending' => 0],
        'observed_ts' => now()->getTimestamp(),
    ], now()->addDay());
}

/** The switch's state in a store of its own, apart from the default one, as in production. */
function studioPowerOwnStore(): void
{
    config([
        'cache.stores.studio_power_test' => ['driver' => 'array', 'serialize' => false],
        'studio_power.cache_store' => 'studio_power_test',
    ]);
}

function studioPowerAdmin(): User
{
    config(['opnform.admin_emails' => ['power-admin@formy.test']]);
    $admin = test()->createUser(['email' => 'power-admin@formy.test', 'name' => 'Ops Person']);
    test()->actingAsUser($admin);

    return $admin;
}

/** An admin who is not signed in: the command names whom it audits under. */
function studioPowerCliAdmin(): User
{
    config(['opnform.admin_emails' => ['power-admin@formy.test']]);

    return test()->createUser(['email' => 'power-admin@formy.test', 'name' => 'Ops Person']);
}

/** A queued Studio job, as the gate sees it. */
function studioPowerGatedJob(): object
{
    return new class () {
        use Batchable;
        use InteractsWithQueue;
        use WaitsForStudioEngine;
    };
}

function studioPowerQueueJob(int $attempts, bool $deadline = true): Job
{
    $job = Mockery::mock(Job::class);
    $job->shouldReceive('retryUntil')->andReturn($deadline ? now()->addDay()->getTimestamp() : null);
    $job->shouldReceive('uuid')->andReturn('gated-job-uuid');
    $job->shouldReceive('attempts')->andReturn($attempts);
    $job->shouldReceive('resolveName')->andReturn('GatedStudioJob');

    return $job;
}

/** Runs the gate; returns whether the job went on to run. */
function studioPowerGate(object $command): bool
{
    $ran = false;
    (new StudioEngineGate())->handle($command, function () use (&$ran) {
        $ran = true;
    });

    return $ran;
}

describe('the setting', function () {
    it('is fixed until an admin moves it, and records who did and why', function () {
        $settings = app(StudioPowerSettings::class);
        expect($settings->record())->toMatchArray(['mode' => 'fixed', 'set_by_id' => null, 'note' => null])
            ->and(app(StudioPower::class)->managed())->toBeFalse();

        $admin = $this->createUser(['name' => 'Ops Person']);
        $settings->update(StudioPowerMode::Auto, $admin, '  weekend test  ');

        expect(app(StudioPowerSettings::class)->record())->toMatchArray([
            'mode' => 'auto',
            'set_by_id' => $admin->id,
            'set_by_name' => 'Ops Person',
            'note' => 'weekend test',
        ]);
    });

    it('needs a cluster to manage before any mode changes what runs', function () {
        studioPowerMode(StudioPowerMode::Auto);
        expect(app(StudioPower::class)->configured())->toBeFalse()
            ->and(app(StudioPower::class)->managed())->toBeFalse()
            ->and(app(StudioPower::class)->engineState())->toBe(StudioPower::READY)
            ->and(app(StudioPower::class)->jobRetryUntil())->toBeNull()
            ->and(app(StudioPower::class)->reconcile())->toMatchArray(['reason' => 'unmanaged', 'mode' => 'auto']);

        FakeStudioCapacity::bind();
        expect(app(StudioPower::class)->managed())->toBeTrue();
    });

    it('manages nothing until the deploy passes both of its fixed counts', function () {
        config([
            'studio_power.cluster' => 'formy-prod',
            'studio_power.engine_service' => 'formy-docs',
            'studio_power.worker_service' => 'formy-queue-documents',
            'studio_power.fixed' => ['engines' => 1, 'workers' => null],
        ]);
        expect(app(StudioCapacityFactory::class)->configured())->toBeFalse()
            ->and(app(StudioCapacityFactory::class)->make('controller'))->toBeNull();

        config(['studio_power.fixed' => ['engines' => null, 'workers' => 4]]);
        expect(app(StudioCapacityFactory::class)->configured())->toBeFalse();

        config(['studio_power.fixed' => ['engines' => 1, 'workers' => 4]]);
        expect(app(StudioCapacityFactory::class)->configured())->toBeTrue();
    });

    it('answers fixed when the setting cannot be read, and refuses to change it', function () {
        $fake = FakeStudioCapacity::bind(3, 8);
        studioPowerMode(StudioPowerMode::Off);
        Schema::drop('settings');
        $settings = app(StudioPowerSettings::class);
        $settings->flush();

        expect($settings->mode())->toBe(StudioPowerMode::Fixed)
            ->and($settings->unreadable())->toBeTrue()
            ->and(app(StudioPower::class)->managed())->toBeFalse()
            ->and(app(StudioPower::class)->pausesCustomers())->toBeFalse()
            ->and(fn () => $settings->update(StudioPowerMode::Auto, null, null))->toThrow(RuntimeException::class)
            ->and(app(StudioPower::class)->reconcile())->toMatchArray(['reason' => 'error', 'error' => 'settings_unreadable'])
            ->and($fake->describes)->toBe(0)
            ->and($fake->scaled)->toBe([]);
    });
});

describe('the admin screen', function () {
    it('is for administrators only', function (string $method) {
        $this->json($method, '/admin/studio-power', ['mode' => 'auto'])->assertUnauthorized();

        config(['opnform.moderator_emails' => ['power-moderator@formy.test']]);
        foreach (['someone@formy.test', 'power-moderator@formy.test'] as $email) {
            $this->actingAs($this->createUser(['email' => $email]), 'api')
                ->json($method, '/admin/studio-power', ['mode' => 'auto'])
                ->assertForbidden();
        }

        expect(app(StudioPowerSettings::class)->mode())->toBe(StudioPowerMode::Fixed);
    })->with(['GET', 'PUT']);

    it('shows where the switch stands and what each position costs a month', function () {
        config([
            'studio_power.fixed' => ['engines' => 1, 'workers' => 4],
            'studio_power.sizes' => ['engine_cpu' => 4096, 'engine_memory' => 8192, 'worker_cpu' => 512, 'worker_memory' => 2048],
        ]);
        studioPowerAdmin();

        $response = $this->getJson('/admin/studio-power')->assertOk()
            ->assertJsonPath('data.mode', 'fixed')
            ->assertJsonPath('data.modes', ['fixed', 'off', 'auto', 'always_on'])
            ->assertJsonPath('data.configured', false)
            ->assertJsonPath('data.managed', false)
            ->assertJsonPath('data.engine_state', null)
            ->assertJsonPath('data.engines.fixed', 1)
            ->assertJsonPath('data.workers.fixed', 4)
            ->assertJsonPath('data.business_hours.timezone', 'Asia/Jerusalem');

        $estimates = $response->json('data.estimates_usd_month');
        expect($estimates['fixed'])->toBe(183)
            ->and($estimates['off'])->toBe(0)
            ->and($estimates['auto'])->toBeLessThan($estimates['always_on'])
            ->and($estimates['always_on'])->toBeLessThan($estimates['fixed']);
    });

    it('switches, audits who did it, and acts on it at once', function () {
        $fake = FakeStudioCapacity::bind(1, 4);
        config(['studio_power.fixed.workers' => 4]);
        studioPowerNight();
        $admin = studioPowerAdmin();

        $this->putJson('/admin/studio-power', ['mode' => 'auto', 'note' => 'Saturday test'])
            ->assertOk()
            ->assertJsonPath('data.mode', 'auto')
            ->assertJsonPath('data.set_by', 'Ops Person')
            ->assertJsonPath('data.note', 'Saturday test')
            ->assertJsonPath('data.managed', true)
            ->assertJsonPath('data.engine_state', StudioPower::ASLEEP)
            ->assertJsonPath('data.applied.from', ['engines' => 1, 'workers' => 4])
            ->assertJsonPath('data.applied.to', ['engines' => 0, 'workers' => 0])
            ->assertJsonPath('data.applied.reason', 'sleeping')
            ->assertJsonPath('data.applied.source', 'admin')
            ->assertJsonPath('data.apply_error', null);

        expect($fake->scaled)->toBe([['workers', 0], ['engines', 0]]);

        $audit = AdminAuditLog::where('action', 'studio_power.update')->sole();
        expect($audit->actor_id)->toBe($admin->id)
            ->and($audit->category)->toBe(AdminAuditLog::CATEGORY_ADMIN)
            ->and($audit->summary)->toBe('Document Studio power switched from fixed to auto')
            ->and($audit->meta['before']['mode'])->toBe('fixed')
            ->and($audit->meta['after']['mode'])->toBe('auto');
    });

    it('rejects a mode it does not know, and a note too long to read', function () {
        studioPowerAdmin();

        $this->putJson('/admin/studio-power', ['mode' => 'turbo'])->assertUnprocessable()->assertJsonValidationErrors('mode');
        $this->putJson('/admin/studio-power', ['mode' => 'auto', 'note' => str_repeat('א', 501)])->assertUnprocessable()->assertJsonValidationErrors('note');

        expect(app(StudioPowerSettings::class)->mode())->toBe(StudioPowerMode::Fixed)
            ->and(AdminAuditLog::where('action', 'studio_power.update')->count())->toBe(0);
    });

    it('changes nothing when the setting cannot be read', function () {
        studioPowerAdmin();
        Schema::drop('settings');

        $this->putJson('/admin/studio-power', ['mode' => 'off'])
            ->assertStatus(503)
            ->assertJsonPath('code', 'settings_unreadable')
            ->assertJsonPath('message', trans('studio.power.settings_unreadable'));

        expect(AdminAuditLog::where('action', 'studio_power.update')->count())->toBe(0);
    });

    it('keeps the switch when ECS refuses the change, and says so', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        $fake->refuse = 'workers';
        studioPowerNight();
        studioPowerAdmin();

        $this->putJson('/admin/studio-power', ['mode' => 'auto'])
            ->assertOk()
            ->assertJsonPath('data.mode', 'auto')
            ->assertJsonPath('data.applied', null)
            ->assertJsonPath('data.apply_error', 'apply_failed');

        expect($fake->pair())->toBe([1, 1])
            ->and(app(StudioPowerSettings::class)->mode())->toBe(StudioPowerMode::Auto);
    });
});

describe('the switch from the command line', function () {
    it('switches as the admin page does, audited under the admin it names, and back to fixed at once', function () {
        $fake = FakeStudioCapacity::bind(1, 4);
        config(['studio_power.fixed.workers' => 4]);
        studioPowerNight();
        $ops = studioPowerCliAdmin();

        $this->artisan('studio:power', ['--set' => 'auto', '--by' => 'power-admin@formy.test', '--note' => 'Saturday test'])
            ->expectsOutput('Studio power: fixed -> auto, audited under power-admin@formy.test.')
            ->expectsOutput('Applied: engines 1 -> 0, workers 4 -> 0 (sleeping).')
            ->assertSuccessful();

        expect($fake->scaled)->toBe([['workers', 0], ['engines', 0]])
            ->and(app(StudioPowerSettings::class)->record())->toMatchArray(['mode' => 'auto', 'set_by_id' => $ops->id, 'note' => 'Saturday test'])
            ->and(app(StudioPower::class)->state()['last_change']['source'])->toBe('cli:studio:power');

        $audit = AdminAuditLog::where('action', 'studio_power.update')->sole();
        expect($audit->actor_id)->toBe($ops->id)
            ->and($audit->category)->toBe(AdminAuditLog::CATEGORY_ADMIN)
            ->and($audit->summary)->toBe('Document Studio power switched from fixed to auto')
            ->and($audit->meta['before']['mode'])->toBe('fixed')
            ->and($audit->meta['after']['mode'])->toBe('auto')
            ->and($audit->meta['via'])->toBe('artisan');

        $this->artisan('studio:power', ['--set' => 'fixed', '--by' => 'power-admin@formy.test', '--status' => true])
            ->expectsOutput('Studio power: auto -> fixed, audited under power-admin@formy.test.')
            ->expectsOutput('Applied: engines 0 -> 1, workers 0 -> 4 (fixed).')
            ->expectsOutputToContain('"mode": "fixed"')
            ->assertSuccessful();

        expect($fake->pair())->toBe([1, 4])
            ->and(AdminAuditLog::where('action', 'studio_power.update')->count())->toBe(2);
    });

    it('refuses a mode it does not know, anyone but an admin, and a note too long to read', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        studioPowerCliAdmin();
        test()->createUser(['email' => 'customer@example.test']);

        $this->artisan('studio:power', ['--set' => 'turbo', '--by' => 'power-admin@formy.test'])->expectsOutputToContain('fixed, off, auto, always_on')->assertFailed();
        $this->artisan('studio:power', ['--set' => 'off'])->expectsOutputToContain('--by')->assertFailed();
        $this->artisan('studio:power', ['--set' => 'off', '--by' => 'customer@example.test'])->assertFailed();
        $this->artisan('studio:power', ['--set' => 'off', '--by' => 'nobody@example.test'])->assertFailed();
        $this->artisan('studio:power', ['--set' => 'off', '--by' => 'power-admin@formy.test', '--note' => str_repeat('א', 501)])->assertFailed();

        expect(app(StudioPowerSettings::class)->mode())->toBe(StudioPowerMode::Fixed)
            ->and(AdminAuditLog::where('action', 'studio_power.update')->count())->toBe(0)
            ->and($fake->scaled)->toBe([]);
    });

    it('keeps the switch when ECS refuses the change, and says so', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        $fake->refuse = 'workers';
        studioPowerNight();
        studioPowerCliAdmin();

        $this->artisan('studio:power', ['--set' => 'auto', '--by' => 'power-admin@formy.test'])
            ->expectsOutputToContain('Saved, but not applied yet')
            ->assertSuccessful();

        expect($fake->pair())->toBe([1, 1])
            ->and(app(StudioPowerSettings::class)->mode())->toBe(StudioPowerMode::Auto)
            ->and(AdminAuditLog::where('action', 'studio_power.update')->count())->toBe(1);
    });

    it('changes nothing when the setting cannot be read', function () {
        studioPowerCliAdmin();
        Schema::drop('settings');

        $this->artisan('studio:power', ['--set' => 'off', '--by' => 'power-admin@formy.test'])
            ->expectsOutputToContain('could not be read')
            ->assertFailed();

        expect(AdminAuditLog::where('action', 'studio_power.update')->count())->toBe(0);
    });
});

describe('off', function () {
    it('closes Studio to customers and tells them their forms are safe', function () {
        FakeStudioCapacity::bind(0, 0);
        [, $workspace] = StudioFakes::actingMember();
        studioPowerMode(StudioPowerMode::Off);

        $this->getJson(route('studio.documents.index', $workspace))
            ->assertForbidden()
            ->assertExactJson(['message' => trans('studio.paused'), 'code' => 'studio_paused']);
        $this->getJson(route('studio.access', $workspace))
            ->assertOk()
            ->assertExactJson(['enabled' => false, 'can_write' => false, 'reason' => 'paused']);
        $this->postJson(route('studio.wake', $workspace))->assertForbidden()->assertJsonPath('code', 'studio_paused');
    });

    it('keeps Studio open to Formy staff', function () {
        FakeStudioCapacity::bind(0, 0);
        StudioFakes::engine();
        config(['opnform.moderator_emails' => ['power-staff@formy.test']]);
        $staff = $this->createUser(['email' => 'power-staff@formy.test']);
        $workspace = $this->createUserWorkspace($staff);
        $this->actingAsUser($staff);
        studioPowerMode(StudioPowerMode::Off);

        $this->getJson(route('studio.access', $workspace))->assertOk()->assertJsonPath('enabled', true);
        $this->getJson(route('studio.documents.index', $workspace))->assertOk();
    });

    it('closes nothing where there is no cluster to manage, like every other mode', function () {
        [, $workspace] = StudioFakes::actingMember();
        studioPowerMode(StudioPowerMode::Off);

        expect(app(StudioPower::class)->pausesCustomers())->toBeFalse();
        $this->getJson(route('studio.access', $workspace))->assertOk()->assertJsonPath('enabled', true);
    });
});

describe('waking', function () {
    it('wakes nothing in fixed', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        [, $workspace] = StudioFakes::actingMember();

        $this->postJson(route('studio.wake', $workspace))
            ->assertOk()
            ->assertExactJson(['power' => ['managed' => false, 'state' => 'ready']]);

        expect($fake->describes)->toBe(0)->and($fake->scaled)->toBe([]);
    });

    it('wakes Studio when it is opened, for a read-only member too', function () {
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerNight();
        Http::fake(['docs-engine.test/*' => Http::failedConnection()]);
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        StudioFakes::grant($workspace);
        $reader = $this->createUser();
        $reader->workspaces()->attach($workspace->id, ['role' => User::ROLE_READONLY]);
        $this->actingAsUser($reader);

        $this->postJson(route('studio.wake', $workspace))
            ->assertOk()
            ->assertExactJson(['power' => ['managed' => true, 'state' => 'starting']]);

        expect($fake->pair())->toBe([1, 1])
            ->and(app(StudioPower::class)->state()['last_change'])->toMatchArray([
                'from' => ['engines' => 0, 'workers' => 0],
                'to' => ['engines' => 1, 'workers' => 1],
                'reason' => 'woken',
                'source' => 'studio:open',
            ]);
    });

    it('wakes after the response inside a web request', function () {
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        $app = app();
        $console = (fn () => $this->isRunningInConsole)->call($app);
        (fn () => $this->isRunningInConsole = false)->call($app);

        try {
            app(StudioPower::class)->wakeSoon('studio:open');
            app(StudioPower::class)->wakeSoon('run', 120);
            expect($fake->scaled)->toBe([]);

            $app->terminate();
        } finally {
            (fn () => $this->isRunningInConsole = $console)->call($app);
        }

        expect($fake->pair())->toBe([3, 5])
            ->and(app(StudioPower::class)->state()['last_change']['source'])->toBe('studio:open');
    });

    it('asks ECS once, however many things wake it at the same moment', function () {
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        $power = app(StudioPower::class);

        $power->wake('a');
        // Nothing observed: only the debounce stands in the way now.
        StudioPower::cache()->forget(StudioPower::STATE_KEY);
        $power->wake('b');

        expect($fake->scaled)->toBe([['engines', 1], ['workers', 1]])
            ->and($fake->describes)->toBe(1);

        $this->travel(31)->seconds();
        $power->wake('c');

        expect($fake->describes)->toBe(2)
            ->and($fake->scaled)->toHaveCount(2);
    });

    it('only ever adds, sized for the documents queued', function () {
        $fake = FakeStudioCapacity::bind(3, 6);
        studioPowerMode(StudioPowerMode::Auto);

        app(StudioPower::class)->wake('a');
        expect($fake->scaled)->toBe([]);

        StudioPower::cache()->flush();
        app(StudioPower::class)->wake('run', 200);
        expect($fake->scaled)->toBe([['engines', 4], ['workers', 8]]);
    });

    it('leaves the change to the controller when another change holds the lock', function () {
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        Log::spy();
        $lock = StudioPower::cache()->lock(StudioPower::LOCK_KEY, 30);
        expect($lock->get())->toBeTrue();

        app(StudioPower::class)->wake('a');

        expect($fake->scaled)->toBe([]);
        Log::shouldNotHaveReceived('warning');
        $lock->release();
    });

    it('lets the CLIs wait for an engine', function () {
        expect(app(StudioPower::class)->wakeAndWait('cli:test', 0))->toBeTrue();

        StudioFakes::engine();
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);

        expect(app(StudioPower::class)->wakeAndWait('cli:test', 0))->toBeTrue()
            ->and($fake->pair())->toBe([1, 1]);
    });

    it('wakes the engine before an eval, says it waits, and stops when none answers', function (string $command, string $next) {
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerSaw(0, 0);
        config(['studio_power.cli_wait_seconds' => 0]);
        $up = false;
        Http::fake(['docs-engine.test/*' => function ($request) use (&$up) {
            return $up ? Http::response(['status' => 'ok']) : (Http::failedConnection())($request);
        }]);

        $this->artisan($command, ['workspace' => 999999])
            ->expectsOutputToContain('Waiting for a docs engine to start')
            ->expectsOutputToContain('No docs engine answered within 0 seconds')
            ->assertFailed();
        expect($fake->pair())->toBe([1, 1]);

        $up = true;
        $this->travel(6)->seconds();

        $this->artisan($command, ['workspace' => 999999])
            ->expectsOutputToContain($next)
            ->doesntExpectOutputToContain('No docs engine answered')
            ->assertFailed();
    })->with([
        'studio:eval' => ['studio:eval', 'No workspace with id 999999.'],
        'studio:eval-form' => ['studio:eval-form', 'Give a workspace with a template and a member.'],
    ]);
});

describe('the engine client', function () {
    it('says starting without calling an engine that is asleep, and wakes it', function () {
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerSaw(0, 0);
        Http::fake();

        expect(app(DocsEngineClient::class)->version())->toBeNull()
            ->and($fake->scaled)->toBe([])
            ->and(fn () => app(DocsEngineClient::class)->concordanceOfTexts(['שלום'], ['שלום']))->toThrow(StudioStartingException::class);

        Http::assertNothingSent();
        expect($fake->pair())->toBe([1, 1]);
    });

    it('says starting when the engine it called has just gone', function (Closure $answer) {
        FakeStudioCapacity::bind(1, 1);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerSaw(1, 1);
        StudioPower::cache()->put(StudioPower::READY_KEY, true, 20);
        Http::fake(['docs-engine.test/*' => $answer()]);

        expect(fn () => app(DocsEngineClient::class)->concordanceOfTexts(['a'], ['a']))
            ->toThrow(StudioStartingException::class);
        expect(app(EngineCalls::class)->count())->toBe(0);
    })->with([
        'no connection' => [fn () => Http::failedConnection()],
        'load balancer 503' => [fn () => Http::response('', 503)],
    ]);

    it('sends work straight to engines that have answered, however slow their health check', function () {
        FakeStudioCapacity::bind(2, 4);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerSaw(2, 4);
        StudioPower::cache()->put(StudioPower::PROBE_FAILED_KEY, true, 5);
        Http::fake([
            'docs-engine.test/healthz' => Http::failedConnection(),
            'docs-engine.test/*' => Http::response(['engine_version' => '0.1.0', 'results' => []]),
        ]);

        expect(app(StudioPower::class)->engineState())->toBe(StudioPower::READY)
            ->and(app(DocsEngineClient::class)->concordanceOfTexts(['a'], ['a']))->toMatchArray(['engine_version' => '0.1.0']);

        $queued = studioPowerQueueJob(1);
        $queued->shouldNotReceive('release');
        $command = studioPowerGatedJob();
        $command->setJob($queued);
        expect(studioPowerGate($command))->toBeTrue();

        Http::assertNotSent(fn ($request) => str_ends_with($request->url(), '/healthz'));
    });

    it('asks the engine first while no recent counts are on record, and goes straight out once a wake wrote them', function (Closure $record) {
        $fake = FakeStudioCapacity::bind(1, 1);
        studioPowerMode(StudioPowerMode::Auto);
        $record();
        Http::fake([
            'docs-engine.test/healthz' => Http::failedConnection(),
            'docs-engine.test/*' => Http::response(['engine_version' => '0.1.0', 'results' => []]),
        ]);

        expect(app(StudioPower::class)->engineState())->toBe(StudioPower::STARTING)
            ->and(fn () => app(DocsEngineClient::class)->concordanceOfTexts(['a'], ['a']))->toThrow(StudioStartingException::class);

        // The wake looked at what runs, needed to add nothing, and wrote it down.
        expect($fake->scaled)->toBe([])
            ->and(app(StudioPower::class)->state()['engines']['desired'])->toBe(1)
            ->and(app(StudioPower::class)->engineState())->toBe(StudioPower::READY)
            ->and(app(DocsEngineClient::class)->concordanceOfTexts(['a'], ['a']))->toMatchArray(['engine_version' => '0.1.0']);
    })->with([
        'none yet' => [fn () => null],
        'the controller stopped writing them' => [function () {
            studioPowerSaw(1, 1);
            test()->travel(3)->minutes();
        }],
    ]);

    it('still says unavailable in fixed', function () {
        FakeStudioCapacity::bind(1, 1);
        Http::fake(['docs-engine.test/*' => Http::failedConnection()]);

        try {
            app(DocsEngineClient::class)->concordanceOfTexts(['a'], ['a']);
            $this->fail('The call should have failed.');
        } catch (DocsEngineException $exception) {
            expect($exception)->not->toBeInstanceOf(StudioStartingException::class)
                ->and($exception->errorCode)->toBe('unavailable');
        }
    });

    it('renders starting as a 503 the browser retries, and counts it for the 5xx alarm to leave out', function () {
        Log::spy();

        $response = (new StudioStartingException('render'))->render();

        expect($response->getStatusCode())->toBe(503)
            ->and($response->headers->get('Retry-After'))->toBe('15')
            ->and($response->getData(true))->toMatchArray(['code' => 'studio_starting', 'retry_after' => 15]);
        Log::shouldHaveReceived('info')->with('StudioStartingAnswered', ['endpoint' => 'render'])->once();
    });

    it('counts the starting 503 of a template preview, which answers it itself', function () {
        [, $workspace] = StudioFakes::actingMember();
        FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerSaw(0, 0);
        Http::fake();
        Log::spy();

        $this->postJson(route('studio.templates.quick.preview', $workspace), ['org_name_he' => 'עיריית הדוגמה'])
            ->assertStatus(503)
            ->assertJsonPath('code', 'studio_starting')
            ->assertJsonPath('pages', []);

        Log::shouldHaveReceived('info')->with('StudioStartingAnswered', ['endpoint' => 'template preview'])->once();
        Http::assertNothingSent();
    });

    it('counts the starting 503 of a document\'s pages, which answers it itself', function () {
        Storage::fake();
        StudioFakes::engine();
        [, $workspace] = StudioFakes::actingMember();
        $this->post(route('studio.documents.store', $workspace), [
            'files' => [UploadedFile::fake()->createWithContent('t8003.pdf', DocumentFixtures::pdf(2))],
        ], ['Accept' => 'application/json'])->assertOk();
        $id = StudioDocument::where('original_filename', 't8003.pdf')->value('id');

        FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerSaw(0, 0);
        Log::spy();

        $this->getJson(route('studio.documents.pages', [$workspace, $id, 1]))
            ->assertStatus(503)
            ->assertJsonPath('code', 'studio_starting')
            ->assertJsonPath('pages', []);
        Log::shouldHaveReceived('info')->with('StudioStartingAnswered', ['endpoint' => 'pages'])->once();
    });

    it('does not count a real engine failure, which the 5xx alarm must see', function () {
        Storage::fake();
        StudioFakes::engine(['render' => fn () => Http::response(['error' => ['code' => 'render_failed', 'message' => 'broken', 'status' => 500]], 500)]);
        [, $workspace] = StudioFakes::actingMember();
        $this->post(route('studio.documents.store', $workspace), [
            'files' => [UploadedFile::fake()->createWithContent('t8003.pdf', DocumentFixtures::pdf(2))],
        ], ['Accept' => 'application/json'])->assertOk();
        $id = StudioDocument::where('original_filename', 't8003.pdf')->value('id');
        Log::spy();

        $response = $this->getJson(route('studio.documents.pages', [$workspace, $id, 1]))->assertStatus(503);

        expect($response->json('code'))->not->toBe('studio_starting');
        Log::shouldNotHaveReceived('info', ['StudioStartingAnswered', ['endpoint' => 'pages']]);
    });
});

describe('the job gate', function () {
    it('lets a job queued in fixed straight through', function () {
        $command = studioPowerGatedJob();
        $command->setJob(studioPowerQueueJob(1, deadline: false));

        expect(studioPowerGate($command))->toBeTrue()
            ->and($command->retryUntil())->toBeNull()
            ->and($command->maxExceptions)->toBe(1);
    });

    it('gives a job a deadline only while the switch manages capacity', function () {
        FakeStudioCapacity::bind();
        studioPowerMode(StudioPowerMode::Auto);
        $this->freezeTime();

        expect(studioPowerGatedJob()->retryUntil()?->getTimestamp())->toBe(now()->addHours(24)->getTimestamp());
    });

    it('puts a job back while an engine starts, and wakes one', function () {
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerSaw(0, 0);
        $this->freezeTime();
        $queued = studioPowerQueueJob(1);
        $queued->shouldReceive('release')->once()->with(15);
        $command = studioPowerGatedJob();
        $command->setJob($queued);

        expect(studioPowerGate($command))->toBeFalse()
            ->and($fake->pair())->toBe([1, 1])
            ->and(app(StudioPower::class)->gateRecord('gated-job-uuid'))->toBe(['releases' => 1, 'since' => now()->getTimestamp()]);
    });

    it('runs the job once an engine answers', function () {
        FakeStudioCapacity::bind(1, 1);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerSaw(1, 1);
        StudioPower::cache()->put(StudioPower::READY_KEY, true, 20);
        app(StudioPower::class)->noteGateRelease('gated-job-uuid');
        $queued = studioPowerQueueJob(2);
        $queued->shouldNotReceive('release');
        $command = studioPowerGatedJob();
        $command->setJob($queued);

        expect(studioPowerGate($command))->toBeTrue();
    });

    it('fails a job whose worker died under it, as its one try would have', function (StudioPowerMode $mode) {
        FakeStudioCapacity::bind(1, 1);
        studioPowerMode($mode);
        $queued = studioPowerQueueJob(2);
        $queued->shouldReceive('fail')->once()->with(Mockery::type(MaxAttemptsExceededException::class));
        $queued->shouldNotReceive('release');
        $command = studioPowerGatedJob();
        $command->setJob($queued);

        expect(studioPowerGate($command))->toBeFalse();
    })->with([StudioPowerMode::Auto, StudioPowerMode::Fixed]);

    it('runs the job anyway after waiting the longest an engine takes to start', function () {
        FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerSaw(0, 0);
        $this->freezeTime();
        app(StudioPower::class)->noteGateRelease('gated-job-uuid');
        $this->travel(900)->seconds();
        $queued = studioPowerQueueJob(2);
        $queued->shouldNotReceive('release');
        $command = studioPowerGatedJob();
        $command->setJob($queued);

        expect(studioPowerGate($command))->toBeTrue();
    });

    it('lets a cancelled run\'s job through to finish', function () {
        FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerSaw(0, 0);
        $queued = studioPowerQueueJob(1);
        $queued->shouldNotReceive('release');
        $command = studioPowerGatedJob();
        $command->withFakeBatch(cancelledAt: CarbonImmutable::now());
        $command->setJob($queued);

        expect(studioPowerGate($command))->toBeTrue();
    });

    it('holds every job that needs an engine, first', function (string $class) {
        expect(class_uses_recursive($class))->toContain(WaitsForStudioEngine::class);
        $middleware = (new ReflectionClass($class))->newInstanceWithoutConstructor()->middleware();
        expect($middleware[0] ?? null)->toBeInstanceOf(StudioEngineGate::class);
    })->with([
        \App\Jobs\Studio\AnalyzeStudioTemplate::class,
        \App\Jobs\Studio\ApplyStudioRunItem::class,
        \App\Jobs\Studio\ClassifyStudioOccurrences::class,
        \App\Jobs\Studio\CompileStudioPlan::class,
        \App\Jobs\Studio\ExportStudioDocuments::class,
        \App\Jobs\Studio\ForecastStudioRun::class,
        \App\Jobs\Studio\InspectStudioDocument::class,
        \App\Jobs\Studio\PreviewStudioRun::class,
        \App\Jobs\Studio\RenderStudioTemplateThumbnail::class,
        \App\Jobs\Studio\RunStudioChatTurn::class,
        RunProposalReview::class,
    ]);
});

describe('queued work', function () {
    it('wakes Studio for work queued for an engine, and for nothing else', function () {
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        $listener = new WakeStudioForQueuedJob();
        $queued = fn (?string $queue, mixed $job) => new JobQueued('redis', $queue, '1', $job, '{}', null);

        $listener->handle($queued('default', new stdClass()));
        $listener->handle($queued(null, new stdClass()));
        $listener->handle($queued('documents', 'App\\Jobs\\SomethingByName'));
        expect($fake->describes)->toBe(0);

        $listener->handle($queued('documents', new stdClass()));
        expect($fake->pair())->toBe([1, 1])
            ->and(app(StudioPower::class)->state()['last_change']['source'])->toBe('queued:stdClass');
    });

    it('wakes Studio for Proposal Review on the default queue', function () {
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        $review = (new ReflectionClass(RunProposalReview::class))->newInstanceWithoutConstructor();

        (new WakeStudioForQueuedJob())->handle(new JobQueued('redis', null, '1', $review, '{}', null));

        expect($fake->pair())->toBe([1, 1]);
    });

    it('hears every job queued', function () {
        Event::fake();

        Event::assertListening(JobQueued::class, WakeStudioForQueuedJob::class);
    });
});

describe('an engine started from none', function () {
    it('holds work for it in fixed too, until it answers', function () {
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerNight();
        studioPowerSaw(0, 0);
        $up = false;
        Http::fake(['docs-engine.test/*' => function ($request) use (&$up) {
            return $up ? Http::response(['status' => 'ok']) : (Http::failedConnection())($request);
        }]);
        [, $workspace] = StudioFakes::actingMember();
        $power = app(StudioPower::class);

        // An admin moves the switch to fixed while Studio sleeps.
        studioPowerMode(StudioPowerMode::Fixed);
        $power->reconcile(source: 'admin', profile: 'wake');

        expect($fake->pair()[0])->toBe(1)
            ->and($power->managed())->toBeFalse()
            ->and($power->settling())->toBeTrue()
            ->and($power->engineState())->toBe(StudioPower::STARTING)
            ->and($power->jobRetryUntil())->not->toBeNull();

        $queued = studioPowerQueueJob(1);
        $queued->shouldReceive('release')->once()->with(15);
        $command = studioPowerGatedJob();
        $command->setJob($queued);
        expect(studioPowerGate($command))->toBeFalse()
            ->and(fn () => app(DocsEngineClient::class)->concordanceOfTexts(['a'], ['a']))->toThrow(StudioStartingException::class);
        $this->postJson(route('studio.wake', $workspace))
            ->assertOk()
            ->assertExactJson(['power' => ['managed' => true, 'state' => 'starting']]);

        $up = true;
        $this->travel(6)->seconds();

        expect($power->engineState())->toBe(StudioPower::READY)
            ->and($power->settling())->toBeFalse()
            ->and($power->jobRetryUntil())->toBeNull();
        $this->postJson(route('studio.wake', $workspace))
            ->assertOk()
            ->assertExactJson(['power' => ['managed' => false, 'state' => 'ready']]);
    });

    it('is never waited for in fixed when an engine was already running', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        config(['studio_power.fixed.workers' => 4]);
        Http::fake();
        $power = app(StudioPower::class);

        $power->reconcile();
        $power->reconcile();

        expect($fake->scaled)->toBe([['workers', 4]])
            ->and($power->settling())->toBeFalse()
            ->and($power->engineState())->toBe(StudioPower::READY)
            ->and($power->jobRetryUntil())->toBeNull();
        Http::assertNothingSent();
    });

    it('stops being waited for after the longest an engine takes to start', function () {
        FakeStudioCapacity::bind(0, 0);
        Http::fake(['docs-engine.test/*' => Http::failedConnection()]);
        $power = app(StudioPower::class);

        $power->reconcile();
        expect($power->settling())->toBeTrue();

        $this->travel(901)->seconds();
        expect($power->settling())->toBeFalse()
            ->and($power->engineState())->toBe(StudioPower::READY);
    });
});

describe('the controller', function () {
    it('runs every minute, one at a time, and frees a stuck run after three minutes', function () {
        $schedule = new Schedule();
        $kernel = app(Kernel::class);
        Closure::bind(fn (Schedule $schedule) => $this->schedule($schedule), $kernel, $kernel::class)($schedule);

        $events = collect($schedule->events())->filter(fn ($event) => str_ends_with((string) $event->command, 'studio:power'));
        expect($events)->toHaveCount(1);

        $event = $events->first();
        expect($event->expression)->toBe('* * * * *')
            ->and($event->withoutOverlapping)->toBeTrue()
            ->and($event->expiresAt)->toBe(3);
    });

    it('keeps the deploy\'s counts in fixed, holding what runs above them while it works', function () {
        $fake = FakeStudioCapacity::bind(3, 8);
        config(['studio_power.fixed.workers' => 4]);
        $call = app(EngineCalls::class)->start();

        expect(app(StudioPower::class)->reconcile()['decision'])->toMatchArray(['engines' => 3, 'workers' => 8, 'reason' => 'fixed_holding'])
            ->and($fake->scaled)->toBe([]);

        app(EngineCalls::class)->finish($call);
        $result = app(StudioPower::class)->reconcile();

        expect($result['change'])->toMatchArray(['reason' => 'fixed', 'source' => 'controller', 'mode' => 'fixed'])
            ->and($fake->scaled)->toBe([['workers', 4], ['engines', 1]]);
    });

    it('adds engines before workers, takes workers away before engines, and logs its heartbeat', function () {
        $fake = FakeStudioCapacity::bind(0, 0);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerNight();
        Log::spy();
        $call = app(EngineCalls::class)->start();

        expect(app(StudioPower::class)->reconcile()['change'])->toMatchArray(['reason' => 'load', 'to' => ['engines' => 1, 'workers' => 1]])
            ->and($fake->scaled)->toBe([['engines', 1], ['workers', 1]]);

        app(EngineCalls::class)->finish($call);
        $this->travel(31)->minutes();

        expect(app(StudioPower::class)->reconcile()['change'])->toMatchArray(['reason' => 'sleeping', 'to' => ['engines' => 0, 'workers' => 0]])
            ->and($fake->scaled)->toBe([['engines', 1], ['workers', 1], ['workers', 0], ['engines', 0]])
            ->and(StudioPower::cache()->get(StudioPower::HEARTBEAT_KEY))->toBe(now()->getTimestamp())
            ->and(app(StudioPower::class)->engineState())->toBe(StudioPower::ASLEEP);

        Log::shouldHaveReceived('info')->with('StudioPowerHeartbeat 1')->twice();
        Log::shouldHaveReceived('info')->with('StudioPowerEngines 1')->once();
        Log::shouldHaveReceived('info')->with('StudioPowerEngines 0')->once();
        Log::shouldHaveReceived('info')->with('StudioPowerEngineCrashes 0')->twice();
    });

    it('keeps Studio up while documents wait in the queue', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerNight();
        Queue::fake();
        foreach (range(1, 60) as $ignored) {
            Queue::pushOn('documents', new stdClass());
        }

        expect(app(StudioPower::class)->reconcile())->toMatchArray([
            'demand' => ['backlog' => 60, 'reserved' => 0, 'in_flight' => 0, 'active_runs' => 0],
        ])->and($fake->pair())->toBe([2, 3]);
    });

    it('changes nothing while another change holds the lock', function () {
        $fake = FakeStudioCapacity::bind(3, 8);
        $lock = StudioPower::cache()->lock(StudioPower::LOCK_KEY, 30);
        expect($lock->get())->toBeTrue();

        expect(app(StudioPower::class)->reconcile()['change'])->toBeNull()
            ->and($fake->scaled)->toBe([]);

        $lock->release();
        app(StudioPower::class)->reconcile();
        expect($fake->scaled)->toBe([['workers', 1], ['engines', 1]]);
    });

    it('keeps the counts a wake raised while it looked', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        studioPowerMode(StudioPowerMode::AlwaysOn);
        $fake->afterDescribe = fn () => app(StudioPower::class)->wake('run', 200);
        $power = app(StudioPower::class);

        expect($power->reconcile()['change'])->toBeNull()
            ->and($fake->pair())->toBe([4, 8])
            ->and($power->state()['engines']['desired'])->toBe(4)
            ->and($power->state()['workers']['desired'])->toBe(8)
            ->and($power->state()['last_change']['reason'])->toBe('woken');
    });

    it('changes from the counts a wake raised while it looked, and takes none away while work waits', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerNight();
        Queue::fake();
        foreach (range(1, 60) as $ignored) {
            Queue::pushOn('documents', new stdClass());
        }
        $fake->afterDescribe = fn () => app(StudioPower::class)->wake('run', 200);

        $result = app(StudioPower::class)->reconcile();

        expect($result['decision'])->toMatchArray(['engines' => 2, 'workers' => 3, 'reason' => 'load'])
            ->and($result['change'])->toBeNull()
            ->and($fake->scaled)->toBe([['engines', 4], ['workers', 8]])
            ->and($fake->pair())->toBe([4, 8]);
    });

    it('keeps its lock through the slowest ECS calls it can make', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerNight();
        $taken = null;
        $fake->afterScale = function () use (&$taken) {
            // Two calls' worth, each retried to its limit (config/studio_power.php).
            $this->travel(61)->seconds();
            $taken = StudioPower::cache()->lock(StudioPower::LOCK_KEY, 30)->get();
        };

        expect(app(StudioPower::class)->reconcile()['change'])->toMatchArray(['reason' => 'sleeping', 'to' => ['engines' => 0, 'workers' => 0]])
            ->and($taken)->toBeFalse()
            ->and($fake->scaled)->toBe([['workers', 0], ['engines', 0]]);
    });

    it('takes nothing more away once its lock ran out and a wake took it', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerNight();
        Log::spy();
        $fake->afterScale = function () {
            // ECS answered long after the lock ran out; a wake came meanwhile.
            $this->travel(2)->minutes();
            app(StudioPower::class)->wake('run', 1);
        };

        app(StudioPower::class)->reconcile();

        expect($fake->scaled)->toBe([['workers', 0], ['engines', 1], ['workers', 1]])
            ->and($fake->pair())->toBe([1, 1])
            ->and(app(StudioPower::class)->state()['engines']['desired'])->toBe(1)
            ->and(app(StudioPower::class)->state()['workers']['desired'])->toBe(1);
        Log::shouldHaveReceived('warning')->with('studio.power.lock_lost', ['component' => 'engines', 'from' => 1, 'to' => 0])->once();
    });

    it('prints a line only when it changed something, and fails when ECS refuses', function () {
        $fake = FakeStudioCapacity::bind(1, 1);

        $this->artisan('studio:power')->doesntExpectOutputToContain('Studio power')->assertSuccessful();

        $fake->desired = ['engines' => 2, 'workers' => 2];
        $this->artisan('studio:power')
            ->expectsOutput('Studio power (fixed): engines 2 -> 1, workers 2 -> 1 (fixed).')
            ->assertSuccessful();

        $fake->desired = ['engines' => 2, 'workers' => 2];
        $fake->refuse = 'workers';
        $this->artisan('studio:power')->expectsOutputToContain('ECS refused')->assertFailed();

        $this->artisan('studio:power --status')->expectsOutputToContain('"mode": "fixed"')->assertSuccessful();
        expect($fake->pair())->toBe([2, 2]);
    });

    // Console output reaches the scheduler's log group without the log
    // formatter, and that group's metric filters read the end of a line.
    it('prints a failure\'s message on its own line, quoted, so it never ends the line', function () {
        $fake = FakeStudioCapacity::bind(2, 2);
        $fake->desired = ['engines' => 2, 'workers' => 2];
        $fake->refuse = 'workers';
        $fake->refusal = "Refused \"x\"\n[2026-11-28 00:00:00] production.INFO: StudioPowerHeartbeat 1\u{2028}StudioPowerEngines 9";

        $this->artisan('studio:power')
            ->expectsOutput('Studio power: "Refused \'x\' [2026-11-28 00:00:00] production.INFO: StudioPowerHeartbeat 1 StudioPowerEngines 9"')
            ->assertFailed();

        $fake->refusal = str_repeat('ש', 400) . "\r\nStudioPowerHeartbeat 1";
        studioPowerNight();
        studioPowerCliAdmin();
        $this->artisan('studio:power', ['--set' => 'auto', '--by' => 'power-admin@formy.test'])
            ->expectsOutput('Saved, but not applied yet ("' . str_repeat('ש', 142) . ' [cut 539 bytes]"). The controller applies it within a minute.')
            ->doesntExpectOutputToContain('StudioPowerHeartbeat')
            ->assertSuccessful();
    });
});

describe('an API boot', function () {
    it('keeps what every task shares through the cache clear it runs', function () {
        studioPowerOwnStore();
        $fake = FakeStudioCapacity::bind(1, 1);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerNight();
        $power = app(StudioPower::class);
        $power->touch(true);
        $power->reconcile();
        $power->noteGateRelease('gated-job-uuid');
        $call = $power->callStarted();

        // What `optimize:clear` runs in the entrypoint of every API task.
        $this->artisan('cache:clear')->assertSuccessful();

        expect(Cache::get(StudioPower::STATE_KEY))->toBeNull()
            ->and($power->state()['engines']['desired'])->toBe(1)
            ->and($power->lastActivity())->not->toBeNull()
            ->and($power->gateRecord('gated-job-uuid')['releases'])->toBe(1)
            ->and(app(EngineCalls::class)->count())->toBe(1)
            ->and($power->engineState())->toBe(StudioPower::READY);

        // The job back from the gate is not taken for one whose worker died.
        $queued = studioPowerQueueJob(2);
        $queued->shouldNotReceive('fail');
        $command = studioPowerGatedJob();
        $command->setJob($queued);
        expect(studioPowerGate($command))->toBeTrue();

        // Nor is Studio put to sleep before its idle window has passed.
        $power->callFinished($call);
        $this->travel(20)->minutes();
        expect($power->reconcile()['change'])->toBeNull()
            ->and($fake->pair())->toBe([1, 1]);
    });

    it('keeps the engine version Studio last had, while it sleeps', function () {
        studioPowerOwnStore();
        FakeStudioCapacity::bind(1, 1);
        studioPowerMode(StudioPowerMode::Auto);
        studioPowerSaw(1, 1);
        Http::fake(['docs-engine.test/healthz' => Http::response(['status' => 'ok', 'engine_version' => '0.5.3.10+b1'])]);
        expect(app(DocsEngineClient::class)->version())->toBe('0.5.3.10');

        studioPowerSaw(0, 0);
        $this->artisan('cache:clear')->assertSuccessful();

        expect(app(DocsEngineClient::class)->version())->toBe('0.5.3.10');
        Http::assertSentCount(1);
    });
});

describe('crashed engines', function () {
    it('tells an engine that died from one that was stopped', function (array $task, bool $crashed) {
        expect(StudioPower::crashed($task))->toBe($crashed);
    })->with([
        'failed to start' => [['stop_code' => 'TaskFailedToStart', 'reason' => 'CannotPullContainerError: pull image manifest has been retried'], true],
        'process exited' => [['stop_code' => 'EssentialContainerExited', 'reason' => 'Essential container in task exited'], true],
        'failed its container health checks' => [['stop_code' => 'ServiceSchedulerInitiated', 'reason' => 'Task failed container health checks'], true],
        'failed its load balancer health checks' => [['stop_code' => 'ServiceSchedulerInitiated', 'reason' => 'Task failed ELB health checks in (target-group arn:aws:elasticloadbalancing:us-east-1:000000000000:targetgroup/formy-docs/0)'], true],
        'ran out of memory' => [['stop_code' => 'ServiceSchedulerInitiated', 'reason' => 'Essential container in task exited', 'containers' => [['exit_code' => 137, 'reason' => 'OutOfMemoryError: Container killed due to memory usage']]], true],
        'scaled in' => [['stop_code' => 'ServiceSchedulerInitiated', 'reason' => 'Scaling activity initiated by (deployment ecs-svc/0000000000000000000)'], false],
        'Spot reclaim' => [['stop_code' => 'SpotInterruption', 'reason' => 'Your Spot Task was interrupted.'], false],
        'stopped by hand' => [['stop_code' => 'UserInitiated', 'reason' => 'Task stopped by user'], false],
    ]);

    it('counts each engine that died once, and none it found already stopped', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        $died = fn (string $task, ?string $at = '2026-10-24T00:00:00+00:00') => [
            'task' => $task,
            'stopped_at' => $at,
            'stop_code' => 'EssentialContainerExited',
            'reason' => 'Essential container in task exited',
            'containers' => [['exit_code' => 1, 'reason' => null]],
        ];
        $power = app(StudioPower::class);

        $fake->stopped = [$died('before')];
        expect($power->reconcile()['crashes'])->toBe(0);

        $fake->stopped = [$died('new', null), $died('before')];
        expect($power->reconcile()['crashes'])->toBe(0);

        $fake->stopped = [$died('new'), $died('before')];
        expect($power->reconcile()['crashes'])->toBe(1)
            ->and($power->reconcile()['crashes'])->toBe(0);
    });

    it('leaves crashes, the heartbeat and the metric lines to the scheduler when an admin saves a mode', function () {
        $fake = FakeStudioCapacity::bind(1, 1);
        $died = fn (string $task) => [
            'task' => $task,
            'stopped_at' => '2026-10-24T00:00:00+00:00',
            'stop_code' => 'EssentialContainerExited',
            'reason' => 'Essential container in task exited',
            'containers' => [['exit_code' => 1, 'reason' => null]],
        ];
        $power = app(StudioPower::class);
        $power->reconcile();
        $beat = StudioPower::cache()->get(StudioPower::HEARTBEAT_KEY);
        Log::spy();
        $this->travel(2)->minutes();

        $fake->stopped = [$died('new')];
        expect($power->reconcile(source: 'admin', profile: 'wake')['crashes'])->toBe(0)
            ->and(StudioPower::cache()->get(StudioPower::HEARTBEAT_KEY))->toBe($beat);
        Log::shouldNotHaveReceived('info', ['StudioPowerHeartbeat 1']);

        expect($power->reconcile()['crashes'])->toBe(1)
            ->and(StudioPower::cache()->get(StudioPower::HEARTBEAT_KEY))->toBe(now()->getTimestamp());
        Log::shouldHaveReceived('info')->with('StudioPowerEngineCrashes 1')->once();
    });
});

describe('engine calls in flight', function () {
    it('never counts below zero, and forgets a call whose process died', function () {
        $calls = app(EngineCalls::class);
        $calls->finish('never-started');
        $calls->finish(null);
        expect($calls->count())->toBe(0);

        $first = $calls->start();
        $calls->start();
        $calls->finish($first);
        $calls->finish($first);
        expect($calls->count())->toBe(1)
            ->and($calls->window())->toBeGreaterThanOrEqual(max(array_map('intval', (array) config('services.docs_engine.timeouts'))) + 60);

        $this->travel($calls->window() + 1)->seconds();
        expect($calls->count())->toBe(0);
    });
});
