<?php

namespace Tests\Helpers;

use App\Models\Billing\Subscription;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementManifest;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Database\Events\TransactionCommitted;
use Illuminate\Database\Events\TransactionRolledBack;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;

abstract class NativeEntitlementPostgresTestCase extends McpOperationsPostgresTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        self::nativeEvents();
        config([
            'formy.pricing_enabled' => true,
            'opnform.extra_pro_users_emails' => [],
            'feature-flags.enabled' => true,
            'feature-flags.flags' => [
                'native_analytics' => ['plan_feature' => 'analytics', 'deployment_flag' => 'formy.upstream_v2.native_test'],
            ],
            'formy.upstream_v2.native_test' => false,
            'native-entitlements.authority_generation' => 1,
        ]);
        $this->adoptFixtureConfiguration();
    }

    public static function nativeEvents(): void
    {
        Event::fake([static fn (string $event): bool => ! str_starts_with($event, 'eloquent.')
            && ! in_array($event, [QueryExecuted::class, TransactionCommitted::class, TransactionRolledBack::class], true)]);
        DB::connection()->setEventDispatcher(Event::getFacadeRoot());
    }

    protected function workerScript(): string
    {
        return 'tests/Postgres/native-entitlement-worker.php';
    }

    protected function assertHolding(int $index): void
    {
        try {
            parent::assertHolding($index);
        } catch (\Symfony\Component\Process\Exception\ProcessTimedOutException $exception) {
            $process = $this->workers[$index]['process'];
            $this->fail($exception->getMessage()."\n".$process->getOutput()."\n".$process->getErrorOutput());
        }
    }

    protected function additionalWorkerConfiguration(): array
    {
        return [
            'native-entitlements' => config('native-entitlements'), 'plans' => config('plans'),
            'formy.pricing_enabled' => config('formy.pricing_enabled'),
            'opnform.extra_pro_users_emails' => config('opnform.extra_pro_users_emails'),
            'feature-flags' => config('feature-flags'), 'formy.upstream_v2' => config('formy.upstream_v2'),
            'pricing' => config('pricing'),
        ];
    }

    protected function nativeFixture(): array
    {
        $actor = User::factory()->create();
        $owner = User::factory()->create();
        $workspace = Workspace::create(['name' => 'Native entitlement fixture']);
        $workspace->users()->attach($actor, ['role' => 'user']);
        $workspace->users()->attach($owner, ['role' => 'admin']);
        $form = Form::factory()->forWorkspace($workspace)->createdBy($actor)->create([
            'slug' => 'native-'.Str::uuid(),
            'title' => 'Native entitlement fixture', 'description' => null, 'properties' => [], 'visibility' => 'draft',
        ]);

        return [$actor, $owner, $workspace, $form];
    }

    protected function readSet(Workspace $workspace, Form $form): EntitlementReadSet
    {
        return new EntitlementReadSet(EntitlementProfile::FormDefinition, [$workspace->id], [$form->id => $workspace->id]);
    }

    protected function subscription(User $owner, string $product): Subscription
    {
        $subscription = $owner->subscriptions()->create([
            'type' => 'default', 'paddle_id' => 'native-'.Str::uuid(), 'status' => 'active',
        ]);
        $subscription->items()->create([
            'product_id' => $product, 'price_id' => 'native-'.Str::uuid(), 'status' => 'active', 'quantity' => 1,
        ]);

        return $subscription;
    }

    protected function adoptFixtureConfiguration(): void
    {
        DB::table('native_entitlement_policy_state')->where('id', 1)->update([
            'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
        ]);
    }
}
