<?php

use App\Models\Billing\Subscription;
use App\Models\User;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    private const TABLE = 'public_statistics_workspace_exclusions';

    public function up(): void
    {
        Schema::create(self::TABLE, function (Blueprint $table): void {
            // No cascading foreign keys: removing the association must not
            // make the workspace's past or future activity publishable.
            $table->unsignedBigInteger('workspace_id')->primary();
            $table->string('source', 32);
            $table->timestamp('recorded_at');
        });

        $legacyOwners = $this->legacyOwners();
        $this->backfillAssociations($legacyOwners);
        $this->backfillAudit($legacyOwners);
        foreach ($this->sources() as $table => [$name, $source, $select]) {
            $this->installTriggers($table, $name, $source, $select);
        }
        // Take shared-table trigger locks only after the audit scan, then
        // catch retained associations written while the first pass ran.
        $this->backfillAssociations($legacyOwners + $this->currentLegacyOwners());
    }

    public function down(): void
    {
        foreach ($this->sources() as $table => [$name]) {
            if (DB::getDriverName() === 'pgsql') {
                DB::unprepared("DROP TRIGGER IF EXISTS {$name} ON {$table}");
                DB::unprepared("DROP FUNCTION IF EXISTS {$name}()");
            } else {
                foreach (['insert', 'update', 'delete'] as $event) {
                    DB::unprepared("DROP TRIGGER IF EXISTS {$name}_{$event}");
                }
            }
        }
        Schema::dropIfExists(self::TABLE);
    }

    /**
     * Database triggers also cover bulk writes and cascading removal, not
     * just Eloquent events. Both sides of a change are retained, with no
     * contract phase, subscription status or reporting-period condition.
     *
     * @return array<string, array{string, string, string}>
     */
    private function sources(): array
    {
        $userMorph = DB::connection()->getPdo()->quote((new User())->getMorphClass());
        $legacy = "type = 'enterprise' AND billable_type = {$userMorph}";

        return [
            'enterprise_customer_workspaces' => ['stats_exclude_link', 'enterprise_link', 'SELECT :row.workspace_id AS workspace_id WHERE :row.workspace_id IS NOT NULL'],
            'enterprise_usage_ledger' => ['stats_exclude_usage', 'enterprise_usage', 'SELECT :row.workspace_id AS workspace_id WHERE :row.workspace_id IS NOT NULL'],
            'enterprise_hours_entries' => ['stats_exclude_hours', 'enterprise_hours', 'SELECT :row.workspace_id AS workspace_id WHERE :row.workspace_id IS NOT NULL'],
            'subscriptions' => ['stats_exclude_subscription', 'legacy_enterprise',
                "SELECT workspace_id FROM user_workspace WHERE user_id = :row.billable_id AND role = 'admin'
                    AND :row.type = 'enterprise' AND :row.billable_type = {$userMorph}"],
            'user_workspace' => ['stats_exclude_membership', 'legacy_enterprise',
                "SELECT :row.workspace_id AS workspace_id WHERE :row.role = 'admin' AND EXISTS
                    (SELECT 1 FROM subscriptions WHERE {$legacy} AND billable_id = :row.user_id)"],
        ];
    }

    private function insert(string $source, string $select): void
    {
        DB::unprepared($this->insertSql($source, $select));
    }

    private function insertSql(string $source, string $select): string
    {
        $table = self::TABLE;
        $insert = DB::getDriverName() === 'mysql' ? 'INSERT IGNORE' : 'INSERT';
        $conflict = DB::getDriverName() === 'mysql' ? '' : ' ON CONFLICT (workspace_id) DO NOTHING';

        return "{$insert} INTO {$table} (workspace_id, source, recorded_at)
            SELECT evidence.workspace_id, '{$source}', CURRENT_TIMESTAMP
            FROM ({$select}) AS evidence WHERE evidence.workspace_id IS NOT NULL{$conflict};";
    }

    private function installTriggers(string $table, string $name, string $source, string $select): void
    {
        $old = $this->insertSql($source, str_replace(':row', 'OLD', $select));
        $new = $this->insertSql($source, str_replace(':row', 'NEW', $select));

        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared("CREATE OR REPLACE FUNCTION {$name}() RETURNS trigger LANGUAGE plpgsql AS \$\$
                BEGIN
                    IF TG_OP <> 'INSERT' THEN {$old} END IF;
                    IF TG_OP <> 'DELETE' THEN {$new} END IF;
                    RETURN NULL;
                END;
                \$\$");
            DB::unprepared("CREATE TRIGGER {$name} AFTER INSERT OR UPDATE OR DELETE ON {$table}
                FOR EACH ROW EXECUTE FUNCTION {$name}()");

            return;
        }

        foreach (['insert' => $new, 'update' => $old . $new, 'delete' => $old] as $event => $body) {
            DB::unprepared("CREATE TRIGGER {$name}_{$event} AFTER {$event} ON {$table}
                FOR EACH ROW BEGIN {$body} END");
        }
    }

    private function backfillAssociations(array $legacyOwners): void
    {
        foreach ([
            'enterprise_customer_workspaces' => 'enterprise_link',
            'enterprise_usage_ledger' => 'enterprise_usage',
            'enterprise_hours_entries' => 'enterprise_hours',
        ] as $table => $source) {
            $this->insert($source, "SELECT DISTINCT workspace_id FROM {$table} WHERE workspace_id IS NOT NULL");
        }

        DB::table('user_workspace')->where('role', 'admin')->whereIn('user_id', array_keys($legacyOwners))
            ->select(['id', 'workspace_id'])->chunkById(1000, function ($memberships): void {
                DB::table(self::TABLE)->insertOrIgnore($memberships->map(fn ($membership) => [
                    'workspace_id' => $membership->workspace_id,
                    'source' => 'legacy_enterprise',
                    'recorded_at' => now(),
                ])->all());
            });
    }

    private function currentLegacyOwners(): array
    {
        return DB::table('subscriptions')
            ->where('type', 'enterprise')
            ->where('billable_type', (new User())->getMorphClass())
            ->distinct()->pluck('billable_id')->mapWithKeys(fn ($id) => [(int) $id => true])->all();
    }

    private function legacyOwners(): array
    {
        $owners = $this->currentLegacyOwners();
        $events = DB::table('admin_audit_logs')
            ->where('action', 'subscription.created')
            ->where('status', 'success')
            ->where('target_type', (new Subscription())->getMorphClass())
            ->where('meta->type', 'enterprise')
            ->select(['id', 'meta->billable_id as owner_id'])->lazyById(1000);
        foreach ($events as $event) {
            if (filter_var($event->owner_id, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) !== false) {
                $owners[(int) $event->owner_id] = true;
            }
        }

        return $owners;
    }

    private function backfillAudit(array $legacyOwners): void
    {
        $rows = DB::table('admin_audit_logs')
            ->where('status', 'success')
            ->whereIn('action', ['enterprise.workspace.link', 'enterprise.workspace.unlink', 'workspace.created', 'workspace.deleted'])
            ->select(['id', 'action', 'workspace_id', 'meta->workspace_id as linked_workspace_id', 'meta->owner_id as owner_id'])
            ->lazyById(1000);

        foreach ($rows as $row) {
            $enterpriseLink = str_starts_with($row->action, 'enterprise.workspace.');
            if (! $enterpriseLink && ! isset($legacyOwners[(int) $row->owner_id])) {
                continue;
            }
            $workspaceId = $enterpriseLink ? ($row->linked_workspace_id ?? $row->workspace_id) : $row->workspace_id;
            if (filter_var($workspaceId, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) === false) {
                continue;
            }
            DB::table(self::TABLE)->insertOrIgnore([
                'workspace_id' => (int) $workspaceId,
                'source' => 'enterprise_audit',
                'recorded_at' => now(),
            ]);
        }
    }
};
