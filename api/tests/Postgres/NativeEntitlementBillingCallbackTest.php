<?php

namespace Tests\Postgres;

use App\Events\Billing\SubscriptionCreated;
use App\Http\Controllers\Webhook\PaddleController;
use App\Jobs\Billing\WorkspaceUsersUpdated;
use App\Listeners\Billing\HandleSubscriptionCreated;
use App\Models\Billing\Subscription;
use App\Models\Billing\SubscriptionItem;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementChanges;
use App\Service\Plans\NativeEntitlementManifest;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Service\Plans\NativeEntitlementWriteCancelled;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Events\Dispatcher;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\HandleExceptions;
use Illuminate\Http\Request;
use Illuminate\Queue\DatabaseQueue;
use Illuminate\Queue\QueueManager;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Laravel\Paddle\Cashier;
use PHPUnit\Framework\TestCase;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Process\Process;
use Tests\Helpers\McpPostgresHarness;

final class NativeEntitlementBillingCallbackTest extends TestCase
{
    private Application $app;
    private string $queue;
    private array $configuration;
    private array $subscriptionEvents = [];
    private array $workers = [];
    private array $vetoes = [];

    protected function setUp(): void
    {
        parent::setUp();
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run the owned PostgreSQL native-billing qualification launcher.');
        }

        $this->app = McpPostgresHarness::boot(fakeEvents: false);
        $this->queue = 'native-billing-'.bin2hex(random_bytes(10));
        $connection = array_replace(config('queue.connections.database'), [
            'connection' => 'pgsql', 'queue' => $this->queue, 'after_commit' => false,
        ]);
        $this->configuration = [
            'formy.pricing_enabled' => true,
            'opnform.extra_pro_users_emails' => [],
            'native-entitlements.authority_generation' => 1,
            'pricing.test.pro' => [
                'product_id' => 'pro_native_billing_pro',
                'pricing' => ['monthly' => 'pri_native_billing_pro_monthly', 'yearly' => 'pri_native_billing_pro_yearly'],
            ],
            'pricing.test.extra_user' => [
                'product_id' => 'pro_native_billing_seat',
                'pricing' => ['monthly' => 'pri_native_billing_seat_monthly', 'yearly' => 'pri_native_billing_seat_yearly'],
            ],
            'queue.default' => 'native-billing',
            'queue.connections.native-billing' => $connection,
            'queue.connections.native-billing-fixtures' => array_replace($connection, ['queue' => $this->queue.'-fixtures']),
            'queue.failed' => ['driver' => 'database-uuids', 'database' => 'pgsql', 'table' => 'failed_jobs'],
        ];
        config($this->configuration);
        // Keep the harness's database guards and ordinary providers, not its bootstrap QueueFake.
        $this->app->forgetInstance('queue');
        Queue::clearResolvedInstance('queue');
        $this->assertSame(QueueManager::class, Queue::getFacadeRoot()::class);
        $this->assertSame(DatabaseQueue::class, Queue::connection()::class);
        $this->assertSame(Dispatcher::class, Event::getFacadeRoot()::class);
        $this->assertSame(Event::getFacadeRoot(), DB::connection()->getEventDispatcher());
        $this->assertFalse(config('queue.connections.native-billing.after_commit'));

        DB::table('native_entitlement_policy_state')->where('id', 1)->update([
            'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
        ]);
        $this->assertSame(1, config('native-entitlements.authority_generation'));
        $this->assertSame(1, DB::table('native_entitlement_policy_state')->where('id', 1)->value('writer_generation'));

        Event::listen(SubscriptionCreated::class, function (SubscriptionCreated $event): void {
            $this->subscriptionEvents[] = [
                'subscription_id' => $event->subscription->id,
                'transaction_level' => DB::transactionLevel(),
                'scope_closed' => app(NativeEntitlementRoots::class)->current() === null,
                'owner_revision' => $event->subscription->fresh()->user->entitlement_revision,
                'items' => $event->subscription->items()->pluck('price_id')->all(),
            ];
        });
    }

    protected function tearDown(): void
    {
        try {
            foreach ($this->workers as $worker) {
                if ($worker->isRunning()) {
                    $worker->stop(0.2);
                }
            }
            if (isset($this->app)) {
                while (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }
                foreach ($this->vetoes as $name) {
                    DB::unprepared('DROP TRIGGER IF EXISTS '.$name.' ON forms');
                    DB::unprepared('DROP FUNCTION IF EXISTS '.$name.'()');
                }
                if (isset($this->queue)) {
                    DB::table('jobs')->whereIn('queue', [$this->queue, $this->queue.'-fixtures'])->delete();
                    DB::table('failed_jobs')->where('queue', $this->queue)->delete();
                }
                DB::disconnect();
                $this->app->flush();
                HandleExceptions::flushState($this);
            }
        } finally {
            parent::tearDown();
        }
    }

    public function test_paddle_creation_waits_for_outer_native_commit_and_real_worker_changes_branding_once(): void
    {
        $fixture = $this->fixture(ownedWorkspaces: 2, includeGuestWorkspace: true);
        $before = $this->forms($fixture);
        $ownerRevision = $fixture['owner']->fresh()->entitlement_revision;
        $billingTransaction = null;

        app(NativeEntitlementChanges::class)->run([$fixture['owner']->id], [], function () use ($fixture, $before, &$billingTransaction): void {
            $this->assertSame(200, $this->webhook($fixture['payload'])->getStatusCode());
            $billingTransaction = DB::scalar('SELECT txid_current()::text');
            $this->assertSame(1, DB::transactionLevel());
            $this->assertSame(1, $fixture['owner']->subscriptions()->count());
            $this->assertSame(1, SubscriptionItem::where('price_id', $fixture['payload']['data']['items'][0]['price']['id'])
                ->whereIn('subscription_id', $fixture['owner']->subscriptions()->select('id'))->count());
            $this->assertSame([], $this->subscriptionEvents);
            $this->assertSame([], $this->queued());
            $this->assertSame($before, $this->forms($fixture));
        });

        $subscription = $fixture['owner']->subscriptions()->sole();
        $this->assertSame(0, DB::transactionLevel());
        $this->assertNull(app(NativeEntitlementRoots::class)->current());
        $this->assertGreaterThan($ownerRevision, $fixture['owner']->fresh()->entitlement_revision);
        $this->assertSame([[
            'subscription_id' => $subscription->id,
            'transaction_level' => 0,
            'scope_closed' => true,
            'owner_revision' => $fixture['owner']->fresh()->entitlement_revision,
            'items' => ['pri_native_billing_pro_monthly'],
        ]], $this->subscriptionEvents);
        $this->assertSame($before, $this->forms($fixture));
        $this->assertCallbackQueued($subscription);
        $history = $this->history($fixture);

        $receipt = $this->worker($fixture);
        $this->assertSame([HandleSubscriptionCreated::class], $this->eventJobs($receipt, 'JobProcessed'));
        $this->assertSame([], $this->eventJobs($receipt, 'JobFailed'));
        $this->assertSame($fixture['paid_form_ids'], array_column($receipt['writes'], 'form_id'));
        $this->assertCount(3, $receipt['scopes']);
        foreach ($receipt['scopes'] as $scope) {
            $this->assertNotSame($billingTransaction, $scope['transaction_id']);
            $this->assertSame(EntitlementProfile::WorkspaceRead->value, $scope['witness']['profile']);
            $this->assertSame(1, $scope['witness']['writer_generation']);
            $this->assertSame(1, $scope['transaction_level']);
            $this->assertTrue($scope['closed']);
            $isPaid = in_array($scope['workspace_id'], $fixture['paid_workspace_ids'], true);
            $this->assertSame($isPaid ? 'pro' : 'free', $scope['tier']);
            $this->assertSame($isPaid, $scope['remove_branding']);
            if ($isPaid) {
                $this->assertSame([[
                    'user_id' => $fixture['owner']->id,
                    'entitlement_revision' => $fixture['owner']->fresh()->entitlement_revision,
                ]], $scope['witness']['owners']);
            }
        }
        $expected = $before;
        foreach ($fixture['paid_form_ids'] as $id) {
            $expected[$id]['no_branding'] = true;
            $expected[$id]['definition_revision']++;
        }
        $this->assertSame($expected, $this->forms($fixture));
        $this->assertSame($history, $this->history($fixture));
        $this->assertSame([WorkspaceUsersUpdated::class], array_column($this->queued(), 'displayName'));

        $seatReceipt = $this->worker($fixture);
        $this->assertSame([WorkspaceUsersUpdated::class], $this->eventJobs($seatReceipt, 'JobProcessed'));
        $this->assertSame([], $seatReceipt['writes']);
        $this->assertSame([], $this->queued());
        $this->assertSame(0, DB::table('failed_jobs')->where('queue', $this->queue)->count());
        $this->assertSame('Webhook already handled', $this->webhook($fixture['payload'])->getContent());
        $this->assertCount(1, $this->subscriptionEvents);
        $this->assertSame([], $this->queued());
        $this->assertSame($expected, $this->forms($fixture));
        $this->assertSame($history, $this->history($fixture));
    }

    public function test_rollback_of_the_outer_billing_writer_discards_the_real_event_queue_and_history(): void
    {
        $fixture = $this->fixture();
        $before = $this->forms($fixture);
        $history = $this->history($fixture);
        try {
            app(NativeEntitlementChanges::class)->run([$fixture['owner']->id], [], function () use ($fixture, $before): void {
                $this->assertSame(200, $this->webhook($fixture['payload'])->getStatusCode());
                $this->assertSame(1, DB::transactionLevel());
                $this->assertSame(1, $fixture['owner']->subscriptions()->count());
                $this->assertSame([], $this->subscriptionEvents);
                $this->assertSame([], $this->queued());
                $this->assertSame($before, $this->forms($fixture));
                throw new RuntimeException('Roll back the completed billing operation.');
            });
            $this->fail('The outer billing transaction did not roll back.');
        } catch (RuntimeException $exception) {
            $this->assertSame('Roll back the completed billing operation.', $exception->getMessage());
        }

        $this->assertBillingRolledBack($fixture, $before, $history);
        $receipt = $this->worker($fixture);
        $this->assertSame([], $receipt['events']);
        $this->assertSame([], $receipt['writes']);
        $this->assertSame([], $receipt['scopes']);
    }

    public function test_actual_paddle_item_save_veto_rolls_back_without_emitting_the_subscription_callback(): void
    {
        $fixture = $this->fixture();
        $before = $this->forms($fixture);
        $history = $this->history($fixture);
        $vetoes = 0;
        Event::listen('eloquent.saving: '.SubscriptionItem::class, static function (SubscriptionItem $item) use ($fixture, &$vetoes): ?bool {
            if ($item->price_id === $fixture['payload']['data']['items'][0]['price']['id']) {
                $vetoes++;

                return false;
            }

            return null;
        });
        try {
            $this->webhook($fixture['payload']);
            $this->fail('Paddle persisted a subscription despite its native item save veto.');
        } catch (NativeEntitlementWriteCancelled) {
            $this->addToAssertionCount(1);
        }
        $this->assertSame(1, $vetoes);
        $this->assertBillingRolledBack($fixture, $before, $history);
        $this->assertSame([], $this->worker($fixture)['events']);
    }

    public function test_worker_save_exception_rolls_back_its_rooted_batch_and_is_failed_not_successfully_replayed(): void
    {
        $fixture = $this->fixture();
        $before = $this->forms($fixture);
        $this->assertSame(200, $this->webhook($fixture['payload'])->getStatusCode());
        $this->assertCallbackQueued($fixture['owner']->subscriptions()->sole());
        $history = $this->history($fixture);
        [$first, $second] = $fixture['paid_form_ids'];
        $name = 'native_billing_veto_'.bin2hex(random_bytes(8));
        $this->vetoes[] = $name;
        // saveQuietly suppresses model events; a real database veto must still abort the whole rooted batch.
        DB::unprepared("CREATE FUNCTION {$name}() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                IF NEW.id = {$second} AND NEW.no_branding IS TRUE AND OLD.no_branding IS NOT TRUE THEN
                    RAISE EXCEPTION 'native billing branding save veto' USING ERRCODE = '23514';
                END IF;
                RETURN NEW;
            END
            $$");
        DB::unprepared("CREATE TRIGGER {$name} BEFORE UPDATE OF no_branding ON forms
            FOR EACH ROW EXECUTE FUNCTION {$name}()");

        $receipt = $this->worker($fixture);
        $this->assertSame([HandleSubscriptionCreated::class], $this->eventJobs($receipt, 'JobProcessing'));
        $this->assertSame([HandleSubscriptionCreated::class], $this->eventJobs($receipt, 'JobFailed'));
        $this->assertSame([HandleSubscriptionCreated::class], $this->eventJobs($receipt, 'JobExceptionOccurred'));
        $this->assertSame([], $this->eventJobs($receipt, 'JobProcessed'));
        $this->assertSame([], $this->eventJobs($receipt, 'JobReleasedAfterException'));
        $this->assertSame([$first, $second], array_column($receipt['writes'], 'form_id'));
        $this->assertCount(1, $receipt['scopes']);
        $this->assertTrue($receipt['scopes'][0]['closed']);
        $this->assertSame(EntitlementProfile::WorkspaceRead->value, $receipt['scopes'][0]['witness']['profile']);
        $this->assertSame('pro', $receipt['scopes'][0]['tier']);
        $this->assertSame([
            'id' => $first, 'no_branding' => true,
            'definition_revision' => $before[$first]['definition_revision'] + 1,
        ], $receipt['writes'][1]['before'][0]);
        $this->assertSame($before, $this->forms($fixture));
        $this->assertSame($history, $this->history($fixture));
        $this->assertSame([], $this->queued());
        $failed = DB::table('failed_jobs')->where('queue', $this->queue)->sole();
        $this->assertSame(HandleSubscriptionCreated::class, json_decode($failed->payload, true, 512, JSON_THROW_ON_ERROR)['displayName']);
        $this->assertStringContainsString('native billing branding save veto', $failed->exception);
        $this->assertStringContainsString('SQLSTATE[23514]', $failed->exception);
        $this->assertStringContainsString('Illuminate\\Database\\QueryException', $failed->exception);
        foreach ($receipt['events'] as $event) {
            $this->assertSame(1, $event['attempts']);
        }
        $empty = $this->worker($fixture);
        $this->assertSame([], $empty['events']);
        $this->assertSame([], $empty['writes']);
        $this->assertSame($before, $this->forms($fixture));
        $this->assertSame(1, DB::table('failed_jobs')->where('queue', $this->queue)->count());
    }

    private function fixture(int $ownedWorkspaces = 1, bool $includeGuestWorkspace = false): array
    {
        Queue::setDefaultDriver('native-billing-fixtures');
        $owner = User::factory()->create();
        $fixture = [
            'owner' => $owner, 'users' => [$owner->id], 'workspaces' => [], 'forms' => [],
            'paid_workspace_ids' => [], 'paid_form_ids' => [],
        ];
        for ($index = 0; $index < $ownedWorkspaces + (int) $includeGuestWorkspace; $index++) {
            $paid = $index < $ownedWorkspaces;
            $admin = $paid ? $owner : User::factory()->create();
            if (! $paid) {
                $fixture['users'][] = $admin->id;
            }
            $workspace = Workspace::create(['name' => 'Native billing callback fixture']);
            $workspace->users()->attach($admin, ['role' => 'admin']);
            if (! $paid) {
                $workspace->users()->attach($owner, ['role' => 'user']);
            } else {
                $fixture['paid_workspace_ids'][] = $workspace->id;
            }
            $fixture['workspaces'][] = $workspace->id;
            for ($number = 0; $number < ($paid ? 2 : 1); $number++) {
                $form = Form::factory()->forWorkspace($workspace)->createdBy($admin)->create([
                    'slug' => 'native-billing-'.Str::uuid(), 'title' => 'Native billing callback',
                    'description' => null, 'properties' => [], 'visibility' => 'draft', 'no_branding' => false,
                ]);
                $fixture['forms'][$form->id] = $workspace->id;
                if ($paid) {
                    $fixture['paid_form_ids'][] = $form->id;
                }
            }
        }
        $class = Cashier::$customerModel;
        $customer = (new $class())->forceFill([
            'billable_type' => $owner->getMorphClass(), 'billable_id' => $owner->id,
            'paddle_id' => 'ctm_'.Str::lower(Str::random(26)), 'trial_ends_at' => null,
        ]);
        $customer->save();
        $fixture['payload'] = [
            'event_id' => 'evt_'.Str::uuid(), 'event_type' => 'subscription.created',
            'occurred_at' => now()->toIso8601String(),
            'data' => [
                'id' => 'sub_'.Str::lower(Str::random(26)), 'customer_id' => $customer->paddle_id,
                'status' => 'active', 'custom_data' => ['subscription_type' => 'default'],
                'items' => [[
                    'price' => ['id' => 'pri_native_billing_pro_monthly', 'product_id' => 'pro_native_billing_pro'],
                    'status' => 'active', 'quantity' => 1,
                ]],
            ],
        ];
        Queue::setDefaultDriver('native-billing');
        $this->assertSame([], $this->queued());
        $this->assertSame([], $this->subscriptionEvents);

        return $fixture;
    }

    private function webhook(array $payload): Response
    {
        return app(PaddleController::class)(Request::create('/paddle/webhook', 'POST', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
        ], json_encode($payload, JSON_THROW_ON_ERROR)));
    }

    private function forms(array $fixture): array
    {
        return DB::table('forms')->whereIn('id', array_keys($fixture['forms']))->orderBy('id')
            ->get(['id', 'no_branding', 'definition_revision'])->mapWithKeys(static fn ($row) => [$row->id => (array) $row])->all();
    }

    private function history(array $fixture): array
    {
        return [
            'users' => DB::table('users')->whereIn('id', $fixture['users'])->orderBy('id')->pluck('entitlement_revision', 'id')->all(),
            'workspaces' => DB::table('workspaces')->whereIn('id', $fixture['workspaces'])->orderBy('id')->pluck('entitlement_revision', 'id')->all(),
            'memberships' => DB::table('user_workspace')->whereIn('workspace_id', $fixture['workspaces'])
                ->orderBy('id')->pluck('authorization_revision', 'id')->all(),
            'policy' => (array) DB::table('native_entitlement_policy_state')->where('id', 1)->first(),
        ];
    }

    private function queued(): array
    {
        return DB::table('jobs')->where('queue', $this->queue)->orderBy('id')->pluck('payload')
            ->map(static fn ($payload) => json_decode($payload, true, 512, JSON_THROW_ON_ERROR))->all();
    }

    private function assertCallbackQueued(Subscription $subscription): void
    {
        $queued = $this->queued();
        $this->assertCount(1, $queued);
        $this->assertSame(HandleSubscriptionCreated::class, $queued[0]['displayName']);
        $this->assertSame(CallQueuedListener::class, $queued[0]['data']['commandName']);
        $this->assertNull($queued[0]['maxTries']);
        $this->assertStringNotContainsString(NativeEntitlementScope::class, $queued[0]['data']['command']);
        $job = unserialize($queued[0]['data']['command']);
        $this->assertInstanceOf(CallQueuedListener::class, $job);
        $this->assertSame(HandleSubscriptionCreated::class, $job->class);
        $this->assertSame('handle', $job->method);
        $this->assertTrue($job->afterCommit);
        $this->assertCount(1, $job->data);
        $this->assertInstanceOf(SubscriptionCreated::class, $job->data[0]);
        $this->assertSame($subscription->id, $job->data[0]->subscription->id);
    }

    private function assertBillingRolledBack(array $fixture, array $forms, array $history): void
    {
        $this->assertSame(0, DB::transactionLevel());
        $this->assertNull(app(NativeEntitlementRoots::class)->current());
        $this->assertSame(0, $fixture['owner']->subscriptions()->count());
        $this->assertSame(0, DB::table('paddle_webhook_events')->where('event_id', $fixture['payload']['event_id'])->count());
        $this->assertSame([], $this->subscriptionEvents);
        $this->assertSame([], $this->queued());
        $this->assertSame($forms, $this->forms($fixture));
        $this->assertSame($history, $this->history($fixture));
    }

    private function worker(array $fixture): array
    {
        $worker = new Process([PHP_BINARY, '-d', 'memory_limit=-1', 'tests/Postgres/native-billing-callback-worker.php'], base_path(), timeout: 40);
        $this->workers[] = $worker;
        $worker->setInput(json_encode([
            'config' => $this->configuration, 'queue' => $this->queue, 'forms' => $fixture['forms'],
        ], JSON_THROW_ON_ERROR)."\n");
        $worker->run();
        $this->assertSame(0, $worker->getExitCode(), $worker->getOutput()."\n".$worker->getErrorOutput());
        $receipt = json_decode(trim($worker->getOutput()), true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame(0, $receipt['exit_code']);
        $this->assertNotSame(getmypid(), $receipt['process_id']);
        $this->assertNotSame(DB::scalar('SELECT pg_backend_pid()'), $receipt['backend_id']);
        $this->assertSame(QueueManager::class, $receipt['queue_manager']);
        $this->assertSame(DatabaseQueue::class, $receipt['queue_driver']);
        $this->assertTrue($receipt['policy_matches']);
        $this->assertSame(1, $receipt['writer_generation']);
        $this->assertSame(0, $receipt['http_attempts']);
        foreach ([$receipt['before'], $receipt['after'], ...$receipt['events']] as $state) {
            $this->assertSame(0, $state['transaction_level']);
            $this->assertTrue($state['scope_closed']);
        }
        foreach ($receipt['writes'] as $write) {
            $this->assertNotNull($write['scope_id']);
            $this->assertGreaterThan(0, $write['transaction_level']);
        }

        return $receipt;
    }

    private function eventJobs(array $receipt, string $event): array
    {
        return array_values(array_map(static fn ($row) => $row['job'], array_filter(
            $receipt['events'],
            static fn ($row) => $row['event'] === $event,
        )));
    }
}
