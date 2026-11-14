<?php

namespace Tests\Postgres;

use App\Models\User;
use App\Models\UserInvite;
use App\Models\Workspace;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Service\WorkspaceInviteService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\HandleExceptions;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use PHPUnit\Framework\TestCase;

final class EnterpriseStatisticsTriggersTest extends TestCase
{
    private const LEDGER = 'public_statistics_workspace_exclusions';

    private ?Application $app = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app = require __DIR__.'/../../bootstrap/app.php';
        $this->app->make(Kernel::class)->bootstrap();
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('127.0.0.1', DB::connection()->getConfig('host'));
        $this->assertStringEndsWith('_test', DB::connection()->getDatabaseName());
        Mail::fake();
        Queue::fake();
        Http::preventStrayRequests();
        DB::beginTransaction();
    }

    protected function tearDown(): void
    {
        try {
            if ($this->app !== null) {
                while (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }
            }
        } finally {
            $this->app?->flush();
            HandleExceptions::flushState($this);
            parent::tearDown();
        }
    }

    public function test_ordinary_signup_invite_membership_and_subscription_writes_do_not_exclude(): void
    {
        $before = DB::table(self::LEDGER)->count();
        $owner = $this->user('owner');
        [$workspace, $role] = app(WorkspaceInviteService::class)->getWorkspaceAndRole(['email' => $owner->email]);
        $workspace->users()->attach($owner, ['role' => $role]);
        $invitee = $this->user('invitee');
        $invite = UserInvite::factory()->create([
            'workspace_id' => $workspace->id, 'email' => $invitee->email, 'role' => 'user',
        ]);
        [$invitedWorkspace, $invitedRole] = app(WorkspaceInviteService::class)->getWorkspaceAndRole([
            'email' => $invitee->email, 'invite_token' => $invite->token,
        ]);
        $invitedWorkspace->users()->attach($invitee, ['role' => $invitedRole]);
        $this->assertSame(UserInvite::ACCEPTED_STATUS, $invite->fresh()->status);

        $subscription = $this->subscription($owner, 'default');
        DB::table('subscriptions')->where('id', $subscription)->update(['status' => 'past_due']);
        $workspace->users()->updateExistingPivot($invitee->id, ['role' => 'admin']);
        $workspace->users()->updateExistingPivot($invitee->id, ['role' => 'user']);
        $workspace->users()->detach($invitee->id);
        DB::table('subscriptions')->where('id', $subscription)->delete();

        $this->assertTrue($owner->fresh()->exists);
        $this->assertFalse($workspace->users()->whereKey($invitee->id)->exists());
        $this->assertSame($before, DB::table(self::LEDGER)->count());
        $this->assertFalse(DB::table(self::LEDGER)->where('workspace_id', $workspace->id)->exists());
        Mail::assertNothingOutgoing();
    }

    public function test_enterprise_subscription_and_membership_writes_exclude_each_workspace_once(): void
    {
        $this->assertEnterpriseWrites();
    }

    private function assertEnterpriseWrites(): void
    {
        $owner = $this->user('enterprise-owner');
        $first = Workspace::factory()->create();
        $first->users()->attach($owner, ['role' => 'admin']);
        $subscription = $this->subscription($owner, 'enterprise');
        $second = Workspace::factory()->create();
        $second->users()->attach($owner, ['role' => 'user']);
        $this->assertSame(1, DB::table(self::LEDGER)->where('workspace_id', $first->id)->count());
        $this->assertFalse(DB::table(self::LEDGER)->where('workspace_id', $second->id)->exists());

        $second->users()->updateExistingPivot($owner->id, ['role' => 'admin']);
        $recorded = DB::table(self::LEDGER)->whereIn('workspace_id', [$first->id, $second->id])
            ->orderBy('workspace_id')->get()->all();
        $this->assertCount(2, $recorded);
        DB::table('subscriptions')->where('id', $subscription)->update(['status' => 'canceled']);
        DB::table('subscriptions')->where('id', $subscription)->update(['type' => 'default']);
        $second->users()->updateExistingPivot($owner->id, ['role' => 'user']);
        $first->users()->detach($owner->id);
        $second->users()->detach($owner->id);
        DB::table('subscriptions')->where('id', $subscription)->delete();

        $this->assertEquals($recorded, DB::table(self::LEDGER)->whereIn('workspace_id', [$first->id, $second->id])
            ->orderBy('workspace_id')->get()->all());
        Mail::assertNothingOutgoing();
    }

    public function test_exclusion_rollback_removes_its_table_triggers_and_functions_before_reapply(): void
    {
        $migration = '2026_10_25_110000_persist_enterprise_public_statistics_exclusions';
        $path = 'database/migrations/'.$migration.'.php';
        $before = DB::table('migrations')->orderBy('migration')->pluck('migration')->all();
        $this->assertContains($migration, $before);
        // A dedicated test batch keeps later unrelated migrations out of this rollback.
        DB::table('migrations')->where('migration', $migration)->update([
            'batch' => (int) DB::table('migrations')->max('batch') + 1,
        ]);
        $last = DB::table('migrations')->orderByDesc('batch')->orderByDesc('migration')->value('migration');
        $this->assertSame($migration, $last);
        $this->assertSame(0, Artisan::call('migrate:rollback', [
            '--path' => [$path], '--step' => 1, '--force' => true, '--no-interaction' => true,
        ]), Artisan::output());
        $this->assertFalse(DB::table('migrations')->where('migration', $migration)->exists());
        $this->assertFalse(Schema::hasTable(self::LEDGER));
        $this->assertSame(0, DB::table('pg_trigger')->where('tgname', 'like', 'stats\_exclude\_%')->count());
        $this->assertSame(0, DB::table('pg_proc')->where('proname', 'like', 'stats\_exclude\_%')->count());
        $this->assertCount(count($before) - 1, DB::table('migrations')->pluck('migration')->all());
        $this->assertSame(0, Artisan::call('migrate', [
            '--path' => [$path], '--force' => true, '--no-interaction' => true,
        ]), Artisan::output());
        $this->assertSame($before, DB::table('migrations')->orderBy('migration')->pluck('migration')->all());
        $this->assertTrue(Schema::hasTable(self::LEDGER));
        $this->assertEnterpriseWrites();
    }

    public function test_audit_backfill_precedes_trigger_locks_and_associations_are_caught_up(): void
    {
        $customer = EnterpriseCustomer::query()->create([
            'slug' => 'pg-stats-'.Str::uuid(), 'name' => 'Synthetic migration fixture',
        ]);
        $workspace = Workspace::factory()->create();
        $migration = require database_path('migrations/2026_10_25_110000_persist_enterprise_public_statistics_exclusions.php');
        $migration->down();
        $connection = DB::connection();
        $events = $connection->getEventDispatcher();
        $connection->setEventDispatcher(clone $events);
        $observed = false;
        $connection->listen(function (QueryExecuted $query) use (&$observed, $customer, $workspace): void {
            if ($observed || ! in_array('enterprise.workspace.link', $query->bindings, true)
                || ! str_contains($query->sql, 'admin_audit_logs')) {
                return;
            }
            $observed = true;
            $this->assertSame(0, DB::table('pg_trigger')
                ->whereIn('tgname', ['stats_exclude_subscription', 'stats_exclude_membership'])->count());
            DB::table('enterprise_customer_workspaces')->insert([
                'enterprise_customer_id' => $customer->id, 'workspace_id' => $workspace->id,
                'linked_at' => now(), 'created_at' => now(), 'updated_at' => now(),
            ]);
            $this->assertFalse(DB::table(self::LEDGER)->where('workspace_id', $workspace->id)->exists());
        });
        try {
            $migration->up();
        } finally {
            $connection->setEventDispatcher($events);
        }
        $this->assertTrue($observed);
        $this->assertSame(1, DB::table(self::LEDGER)->where('workspace_id', $workspace->id)->count());
        $this->assertSame(2, DB::table('pg_trigger')
            ->whereIn('tgname', ['stats_exclude_subscription', 'stats_exclude_membership'])->count());
    }

    private function user(string $name): User
    {
        return User::factory()->create(['email' => $name.'-'.Str::uuid().'@stats-trigger-test.invalid']);
    }

    private function subscription(User $owner, string $type): int
    {
        return DB::table('subscriptions')->insertGetId([
            'billable_type' => $owner->getMorphClass(), 'billable_id' => $owner->id,
            'type' => $type, 'paddle_id' => 'statistics-test-'.Str::uuid(), 'status' => 'active',
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }
}
