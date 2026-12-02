<?php

use App\Console\Commands\CheckNativeEntitlementEpoch;
use App\Http\Middleware\RefuseWhileEntitlementWritesFrozen;
use App\Jobs\Billing\StartPlanTrial;
use App\Jobs\Billing\WorkspaceUsersUpdated;
use App\Jobs\Middleware\DeferWhileEntitlementWritesFrozen;
use App\Jobs\Signing\PublishSigningReminder;
use App\Listeners\Billing\HandleSubscriptionCreated;
use App\Models\License;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementWritesFrozen;
use App\Service\Plans\NativeEntitlementChanges;
use App\Service\Plans\NativeEntitlementFreeze;
use App\Service\Plans\PlanTrialService;
use Carbon\CarbonImmutable;
use Illuminate\Queue\CallQueuedHandler;
use Illuminate\Queue\Jobs\FakeJob;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;

/*
 * The entitlement write freeze a native entitlement re-seal holds instead of
 * draining every writer (docs/development/mcp-durable-operations.mdx,
 * "Re-sealing"). While it holds, billing and entitlement writes are refused or
 * deferred, never lost, and everything else, form submissions first, keeps
 * working.
 */

function entitlementFreeze(): NativeEntitlementFreeze
{
    return app(NativeEntitlementFreeze::class);
}

function freezeEntitlementWrites(string $holder = 'deploy-prod/1', int $minutes = 30): CarbonImmutable
{
    return entitlementFreeze()->freeze($holder, $minutes);
}

function staleNativeEntitlementSeal(): void
{
    DB::table('native_entitlement_policy_state')->where('id', 1)->update(['config_fingerprint' => str_repeat('a', 64)]);
}

function freezeSubscription($user, string $status = 'active')
{
    return $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_'.Str::lower(Str::random(26)),
        'status' => $status,
    ]);
}

function postFrozenPaddleWebhook(array $payload): Illuminate\Testing\TestResponse
{
    $body = json_encode($payload);
    $timestamp = time();
    $signature = 'ts='.$timestamp.';h1='.hash_hmac('sha256', "{$timestamp}:{$body}", 'pdl_ntfset_testsecret');

    return test()->call(
        'POST',
        '/paddle/webhook',
        [],
        [],
        [],
        ['HTTP_PADDLE_SIGNATURE' => $signature, 'CONTENT_TYPE' => 'application/json'],
        $body
    );
}

describe('the freeze itself', function () {
    it('holds until it expires by itself', function () {
        expect(entitlementFreeze()->active())->toBeFalse();

        $until = freezeEntitlementWrites('deploy-prod/1', 30);

        expect(entitlementFreeze()->current())
            ->until->toEqual($until)
            ->holder->toBe('deploy-prod/1');

        $this->travel(29)->minutes();
        expect(entitlementFreeze()->active())->toBeTrue();

        // A deploy that died never lifts it: billing must not stay frozen.
        $this->travel(2)->minutes();
        expect(entitlementFreeze()->active())->toBeFalse();
        entitlementFreeze()->assertWritable();
    });

    it('refuses a second holder, lets the holder extend it, and lifts idempotently', function () {
        freezeEntitlementWrites('deploy-prod/1', 10);

        expect(fn () => freezeEntitlementWrites('reseal/2', 10))
            ->toThrow(RuntimeException::class, 'already frozen by deploy-prod/1');

        $extended = freezeEntitlementWrites('deploy-prod/1', 60);
        expect(entitlementFreeze()->current()->until)->toEqual($extended);

        expect(entitlementFreeze()->lift('reseal/2'))->toBe('other')
            ->and(entitlementFreeze()->active())->toBeTrue()
            ->and(entitlementFreeze()->lift('deploy-prod/1'))->toBe('lifted')
            ->and(entitlementFreeze()->active())->toBeFalse()
            ->and(entitlementFreeze()->lift('deploy-prod/1'))->toBe('none');

        freezeEntitlementWrites('deploy-prod/1', 10);
        expect(entitlementFreeze()->lift('someone-else', force: true))->toBe('lifted');
    });

    it('only extends a freeze the holder still holds when asked to extend', function () {
        freezeEntitlementWrites('deploy-prod/1', 10);
        $extended = entitlementFreeze()->freeze('deploy-prod/1', 90, extendOnly: true);
        expect(entitlementFreeze()->current()->until)->toEqual($extended);

        expect(fn () => entitlementFreeze()->freeze('reseal/2', 90, extendOnly: true))
            ->toThrow(RuntimeException::class, 'already frozen by deploy-prod/1');

        $this->travel(91)->minutes();
        expect(fn () => entitlementFreeze()->freeze('deploy-prod/1', 90, extendOnly: true))
            ->toThrow(RuntimeException::class, 'no longer holds the entitlement write freeze')
            ->and(entitlementFreeze()->active())->toBeFalse();

        freezeEntitlementWrites('deploy-prod/1', 10);
        entitlementFreeze()->lift('deploy-prod/1');
        expect(fn () => entitlementFreeze()->freeze('deploy-prod/1', 90, extendOnly: true))
            ->toThrow(RuntimeException::class, 'no longer holds the entitlement write freeze')
            ->and(entitlementFreeze()->active())->toBeFalse();
    });

    it('runs a fenced writer only while unfrozen, and never starts one under the freeze', function () {
        expect(entitlementFreeze()->whileWritable(fn () => 'ran'))->toBe('ran');

        freezeEntitlementWrites();
        $ran = false;
        expect(function () use (&$ran) {
            entitlementFreeze()->whileWritable(function () use (&$ran) {
                $ran = true;
            });
        })->toThrow(EntitlementWritesFrozen::class);
        expect($ran)->toBeFalse();
    });

    it('takes an expired freeze over and rejects bad holders and lengths', function () {
        freezeEntitlementWrites('deploy-prod/1', 1);
        $this->travel(2)->minutes();
        freezeEntitlementWrites('reseal/2', 5);
        expect(entitlementFreeze()->current()->holder)->toBe('reseal/2');

        expect(fn () => freezeEntitlementWrites('bad holder', 5))->toThrow(InvalidArgumentException::class)
            ->and(fn () => freezeEntitlementWrites('deploy-prod/1', 0))->toThrow(InvalidArgumentException::class)
            ->and(fn () => freezeEntitlementWrites('deploy-prod/1', 121))->toThrow(InvalidArgumentException::class);
    });

    it('is taken and lifted by the artisan commands the re-seal runs', function () {
        $this->artisan('native-entitlements:freeze', ['--holder' => 'deploy-prod/7', '--minutes' => 45])
            ->expectsOutputToContain('frozen by deploy-prod/7')
            ->assertExitCode(0);
        expect(entitlementFreeze()->current()->holder)->toBe('deploy-prod/7');

        $this->artisan('native-entitlements:freeze', ['--holder' => 'deploy-prod/7', '--minutes' => 90, '--extend' => true])
            ->assertExitCode(0);
        expect(entitlementFreeze()->current()->until->greaterThan(now()->addMinutes(89)))->toBeTrue();

        $this->artisan('native-entitlements:freeze', ['--holder' => 'reseal/8'])->assertExitCode(1);
        $this->artisan('native-entitlements:freeze', ['--holder' => 'reseal/8', '--extend' => true])->assertExitCode(1);
        $this->artisan('native-entitlements:unfreeze', ['--holder' => 'reseal/8'])->assertExitCode(2);
        expect(entitlementFreeze()->active())->toBeTrue();

        $this->artisan('native-entitlements:unfreeze', ['--holder' => 'deploy-prod/7'])->assertExitCode(0);
        expect(entitlementFreeze()->active())->toBeFalse();
        $this->artisan('native-entitlements:unfreeze', ['--holder' => 'deploy-prod/7'])
            ->expectsOutputToContain('were not frozen')
            ->assertExitCode(0);
    });
});

describe('the gateway refuses billing and entitlement writes', function () {
    it('refuses a subscription, its items and a customer, and writes nothing', function () {
        $user = $this->createUser();
        $subscription = freezeSubscription($user);
        freezeEntitlementWrites();

        expect(fn () => freezeSubscription($user))->toThrow(EntitlementWritesFrozen::class)
            ->and(fn () => $subscription->update(['status' => 'canceled']))->toThrow(EntitlementWritesFrozen::class)
            ->and(fn () => $subscription->items()->create([
                'product_id' => 'pro_1', 'price_id' => 'pri_1', 'status' => 'active', 'quantity' => 1,
            ]))->toThrow(EntitlementWritesFrozen::class)
            ->and(fn () => $user->customer()->create(['paddle_id' => 'ctm_frozen', 'name' => 'n', 'email' => 'e@example.test']))
            ->toThrow(EntitlementWritesFrozen::class);

        expect($user->subscriptions()->count())->toBe(1)
            ->and($subscription->fresh()->status)->toBe('active')
            ->and(DB::table('subscription_items')->count())->toBe(0)
            ->and(DB::table('customers')->count())->toBe(0);
    });

    it('refuses a licence and an account flag', function () {
        $user = $this->createUser();
        freezeEntitlementWrites();

        expect(fn () => License::create([
            'license_key' => 'frozen-key', 'license_provider' => 'appsumo', 'status' => License::STATUS_ACTIVE,
            'user_id' => $user->id, 'meta' => ['tier' => 1],
        ]))->toThrow(EntitlementWritesFrozen::class)
            ->and(fn () => FeatureFlags::set($user, FeatureFlags::knownKeys()[0], true))
            ->toThrow(EntitlementWritesFrozen::class);

        expect(DB::table('licenses')->count())->toBe(0)
            ->and(DB::table('user_feature_flags')->count())->toBe(0);
    });

    it('rolls back a write that changed a billing fact through a path the edge checks missed', function () {
        $user = $this->createUser();
        freezeEntitlementWrites();

        expect(fn () => app(NativeEntitlementChanges::class)->run([$user->id], [], function () use ($user): void {
            DB::table('subscriptions')->insert([
                'billable_type' => $user->getMorphClass(), 'billable_id' => $user->id, 'type' => 'default',
                'paddle_id' => 'sub_backdoor', 'status' => 'active', 'created_at' => now(), 'updated_at' => now(),
            ]);
        }))->toThrow(EntitlementWritesFrozen::class);

        expect(DB::table('subscriptions')->where('paddle_id', 'sub_backdoor')->exists())->toBeFalse();
    });

    it('lets every write through again once the freeze lifts', function () {
        $user = $this->createUser();
        freezeEntitlementWrites();
        expect(fn () => freezeSubscription($user))->toThrow(EntitlementWritesFrozen::class);

        entitlementFreeze()->lift('deploy-prod/1');

        freezeSubscription($user);
        expect($user->subscriptions()->count())->toBe(1);
    });
});

describe('everything else keeps working', function () {
    it('accepts form submissions and lets owners edit forms and their profile', function () {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);
        freezeEntitlementWrites();

        $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))
            ->assertSuccessful();
        expect($form->submissions()->count())->toBe(1);

        $form->update(['title' => 'Edited during a re-seal']);
        expect($form->fresh()->title)->toBe('Edited during a re-seal');

        $this->patchJson('/settings/profile', ['name' => 'Renamed', 'email' => $user->email])->assertSuccessful();
        expect($user->fresh()->name)->toBe('Renamed');
    });

    it('lets a write that leaves every billing fact alone through the gateway', function () {
        $user = $this->createUser();
        freezeEntitlementWrites();

        app(NativeEntitlementChanges::class)->run([$user->id], [], function () use ($user): void {
            DB::table('users')->where('id', $user->id)->update(['name' => 'Still writable']);
        });

        expect($user->fresh()->name)->toBe('Still writable');
    });

    it('creates a workspace and adds a member', function () {
        $user = $this->createUser();
        freezeEntitlementWrites();

        $workspace = $this->createUserWorkspace($user);

        expect($user->fresh()->workspaces()->whereKey($workspace->id)->exists())->toBeTrue();
    });
});

describe('the edges answer a retryable 503', function () {
    it('answers a billing route with a localized billing_updating and Retry-After', function () {
        $this->actingAsUser();
        freezeEntitlementWrites('deploy-prod/1', 30);
        Log::spy();

        $response = $this->postJson(route('subscription.cancel'))
            ->assertStatus(503)
            ->assertHeader('Retry-After', '300')
            ->assertJson([
                'code' => EntitlementWritesFrozen::CODE,
                'retry_after' => 300,
                'message' => trans('messages.billing.updating', [], 'en'),
            ]);
        expect($response->headers->get('Cache-Control'))->toContain('no-store');

        Log::shouldHaveReceived('info')->with('EntitlementWritesFrozenAnswered', Mockery::any())->once();
        Log::shouldNotHaveReceived('error');
    });

    it('says it in Hebrew too', function () {
        expect(trans('messages.billing.updating', [], 'he'))->toContain('בעוד כמה דקות')
            ->and(trans('messages.billing.updating', [], 'en'))->toContain('try again in a few minutes');
    });

    it('waits the remaining freeze when that is shorter, but at least half a minute', function () {
        $exception = new EntitlementWritesFrozen(CarbonImmutable::now()->addSeconds(90));
        expect($exception->retryAfterSeconds())->toBeGreaterThanOrEqual(89)->toBeLessThanOrEqual(90);
        expect((new EntitlementWritesFrozen(CarbonImmutable::now()->addSeconds(5)))->retryAfterSeconds())->toBe(30);
    });

    it('guards every route that changes billing or entitlements, and no public form route', function () {
        $guarded = collect(Route::getRoutes()->getRoutes())
            ->filter(fn ($route) => in_array('entitlements.unfrozen', $route->gatherMiddleware(), true))
            ->map(fn ($route) => implode('|', array_diff($route->methods(), ['HEAD'])).' '.$route->uri())
            ->sort()->values()->all();

        expect($guarded)->toEqualCanonicalizing([
            'POST plan-trial/start',
            'PUT subscription/update-customer-details',
            'POST subscription/checkout/recovery/bootstrap',
            'POST subscription/checkout/{subscription}/{plan}/bootstrap',
            'POST subscription/upgrade-to-yearly',
            'POST subscription/change-plan',
            'POST subscription/cancel',
            'POST subscription/resume',
            'PATCH moderator/extend-trial',
            'POST moderator/grant-plan-subscription',
            'POST moderator/self/plan-tier',
            'PATCH moderator/cancellation-subscription',
            'PATCH moderator/refund-payment',
            'PATCH moderator/apply-discount',
            'POST moderator/discount-requests/{discountRequest}/approve',
            'PATCH moderator/billing/customer',
            'POST moderator/users/{user}/feature-flags',
            'POST admin/enterprise/customers/{customer}/contracts',
            'PATCH admin/enterprise/contracts/{contract}',
            'POST admin/enterprise/contracts/{contract}/activate',
            'POST admin/enterprise/contracts/{contract}/cancel',
            'POST admin/enterprise/contracts/{contract}/renew',
            'POST admin/enterprise/customers/{customer}/workspaces',
            'DELETE admin/enterprise/customers/{customer}/workspaces/{link}',
            'POST pro-offers/{token}/accept',
        ]);
        expect(app('router')->getMiddleware()['entitlements.unfrozen'])->toBe(RefuseWhileEntitlementWritesFrozen::class);
    });

    it('turns a Paddle webhook away unclaimed, so Paddle redelivers it after the freeze', function () {
        Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
        freezeEntitlementWrites();
        $payload = ['event_id' => 'evt_during_reseal', 'event_type' => 'api_key.expiring', 'data' => []];

        postFrozenPaddleWebhook($payload)
            ->assertStatus(503)
            ->assertHeader('Retry-After')
            ->assertJson(['code' => EntitlementWritesFrozen::CODE]);
        expect(DB::table('paddle_webhook_events')->where('event_id', 'evt_during_reseal')->exists())->toBeFalse();

        entitlementFreeze()->lift('deploy-prod/1');

        postFrozenPaddleWebhook($payload)->assertOk();
        expect(DB::table('paddle_webhook_events')->where('event_id', 'evt_during_reseal')->value('processed_at'))->not->toBeNull();
    });

    it('releases the claim of a Paddle webhook the freeze catches mid-way, and applies nothing', function () {
        Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
        Mail::fake();
        $user = $this->createUser();
        $user->customer()->create(['paddle_id' => 'ctm_'.str_repeat('f', 26), 'name' => $user->name, 'email' => $user->email]);
        $frozen = false;
        // The freeze lands after the edge check passed and the event was claimed.
        DB::listen(function ($query) use (&$frozen): void {
            if (! $frozen && str_starts_with(strtolower($query->sql), 'insert') && str_contains($query->sql, 'paddle_webhook_events')) {
                $frozen = true;
                freezeEntitlementWrites();
            }
        });

        postFrozenPaddleWebhook([
            'event_id' => 'evt_mid_freeze', 'event_type' => 'subscription.created', 'occurred_at' => now()->toIso8601String(),
            'data' => [
                'id' => 'sub_'.str_repeat('g', 26), 'status' => 'active', 'customer_id' => 'ctm_'.str_repeat('f', 26),
                'custom_data' => ['subscription_type' => 'default'],
                'items' => [['status' => 'active', 'quantity' => 1, 'price' => ['id' => 'pri_frozen', 'product_id' => 'pro_frozen']]],
            ],
        ])->assertStatus(503)->assertJson(['code' => EntitlementWritesFrozen::CODE]);

        expect($frozen)->toBeTrue()
            ->and(DB::table('paddle_webhook_events')->where('event_id', 'evt_mid_freeze')->exists())->toBeFalse()
            ->and($user->subscriptions()->count())->toBe(0);
    });

    it('turns an AppSumo licence event away with a 503 AppSumo retries', function () {
        config(['services.appsumo.api_key' => 'test-appsumo-api-key']);
        freezeEntitlementWrites();
        $payload = ['event' => 'activate', 'license_key' => 'frozen-appsumo-key', 'plan_id' => 'p1'];
        $signature = hash_hmac('sha256', json_encode($payload), 'test-appsumo-api-key');

        $this->postJson(route('appsumo.webhook'), $payload, ['x-appsumo-signature' => $signature])
            ->assertStatus(503)
            ->assertJson(['code' => EntitlementWritesFrozen::CODE]);
        expect(DB::table('licenses')->count())->toBe(0);
    });
});

describe('queued and scheduled writers wait', function () {
    it('re-queues a refused job as a fresh copy instead of failing it', function () {
        Queue::fake();
        $job = (new StartPlanTrial(42))->withFakeQueueInteractions();
        Log::spy();

        $result = (new DeferWhileEntitlementWritesFrozen())->handle($job, function (): never {
            throw new EntitlementWritesFrozen(CarbonImmutable::now()->addMinutes(10));
        });

        expect($result)->toBeNull()
            ->and($job->job->isDeleted())->toBeTrue()
            ->and($job->job->isReleased())->toBeFalse()
            ->and($job->job->hasFailed())->toBeFalse();
        Queue::assertPushed(StartPlanTrial::class, fn (StartPlanTrial $copy) => $copy->formId === 42 && $copy->job === null);
        Log::shouldHaveReceived('info')->with('NativeEntitlementJobDeferred', Mockery::any())->once();
    });

    it('lets the refusal through when nothing queued the job', function () {
        $job = new StartPlanTrial(42);

        expect(fn () => (new DeferWhileEntitlementWritesFrozen())->handle($job, function (): never {
            throw new EntitlementWritesFrozen(CarbonImmutable::now()->addMinutes(10));
        }))->toThrow(EntitlementWritesFrozen::class);
    });

    it('defers a plan trial through the real queue pipeline rather than swallowing the refusal', function () {
        Queue::fake();
        $user = $this->createUser();
        $form = $this->createForm($user, $this->createUserWorkspace($user));
        $this->mock(PlanTrialService::class)->shouldReceive('startForForm')
            ->andThrow(new EntitlementWritesFrozen(CarbonImmutable::now()->addMinutes(10)));
        $fake = new FakeJob();

        app(CallQueuedHandler::class)->call($fake, ['command' => serialize(new StartPlanTrial($form->id))]);

        expect($fake->isDeleted())->toBeTrue()->and($fake->hasFailed())->toBeFalse();
        Queue::assertPushed(StartPlanTrial::class, fn (StartPlanTrial $copy) => $copy->formId === $form->id);
    });

    it('puts the deferral on every queued entitlement writer', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $subscription = freezeSubscription($user);

        foreach ([
            (new StartPlanTrial(1))->middleware(),
            (new PublishSigningReminder((string) Str::uuid()))->middleware(),
            (new WorkspaceUsersUpdated($workspace))->middleware(),
            (new HandleSubscriptionCreated())->middleware(new App\Events\Billing\SubscriptionCreated($subscription)),
        ] as $middleware) {
            expect(collect($middleware)->contains(fn ($m) => $m instanceof DeferWhileEntitlementWritesFrozen))->toBeTrue();
        }
    });

    it('skips the scheduled grant pass and reminder maintenance while frozen, as a success', function () {
        freezeEntitlementWrites();

        $this->artisan('subscriptions:process-pro-grants')
            ->expectsOutputToContain('Skipped: a native entitlement re-seal holds the entitlement write freeze')
            ->assertExitCode(0);
        $this->artisan('formy:maintain-signing-reminder-publications')
            ->expectsOutputToContain('Skipped: a native entitlement re-seal holds the entitlement write freeze')
            ->assertExitCode(0);
    });

    it('lists jobs the freeze failed for native-entitlements:retry-failed', function () {
        DB::table('failed_jobs')->insert([
            'uuid' => (string) Str::uuid(), 'connection' => 'redis', 'queue' => 'default',
            'payload' => json_encode(['displayName' => 'App\\Jobs\\Something']),
            'exception' => EntitlementWritesFrozen::class.': Billing and entitlement writes are frozen', 'failed_at' => now(),
        ]);

        $this->artisan('native-entitlements:retry-failed', ['--dry-run' => true])
            ->expectsOutputToContain('1 failed job(s) would be retried')
            ->assertExitCode(0);
    });
});

describe('the stale-state check during a re-seal', function () {
    it('refuses a writer generation change at the deploy gate, which only the full drain can re-seal', function () {
        DB::table('native_entitlement_policy_state')->update(['writer_generation' => EntitlementProfile::WRITER_GENERATION + 1]);

        $this->artisan('native-entitlements:check', ['--deploy-gate' => true])
            ->expectsOutputToContain('writer generation')
            ->assertExitCode(CheckNativeEntitlementEpoch::GENERATION);
    });

    it('does not raise the stale-state alarm for a re-seal in progress, unless asked to be strict', function () {
        staleNativeEntitlementSeal();
        freezeEntitlementWrites();
        Log::spy();

        $this->artisan('native-entitlements:check')->expectsOutputToContain('a re-seal is in progress')->assertExitCode(0);
        Log::shouldNotHaveReceived('critical');

        $this->artisan('native-entitlements:check', ['--strict' => true])->assertExitCode(1);
        $this->artisan('native-entitlements:check', ['--deploy-gate' => true])->assertExitCode(CheckNativeEntitlementEpoch::STALE);

        entitlementFreeze()->lift('deploy-prod/1');
        $this->artisan('native-entitlements:check')->assertExitCode(1);
        Log::shouldHaveReceived('critical')->withArgs(fn ($message) => str_starts_with($message, 'NativeEntitlementConfigStale:'));
    });

    it('refuses to mix the freeze re-seal with the drain re-seal', function () {
        staleNativeEntitlementSeal();
        freezeEntitlementWrites();

        $this->artisan('native-entitlements:advance', ['--under-freeze' => 'deploy-prod/1', '--acknowledge-writer-drain' => true])
            ->expectsOutputToContain('not both')
            ->assertExitCode(1);
        expect(DB::table('native_entitlement_policy_state')->value('config_fingerprint'))->toBe(str_repeat('a', 64));
    });
});
