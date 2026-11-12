<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * CashCow stores and Morning connections that existed before partner
 * connections did, so /admin shows them from day one. The observers in
 * FireberryServiceProvider keep them in step from here on.
 *
 * Query builder only, on purpose: a migration must mean the same thing
 * whenever it runs, so it reads the partners' rows as stored and applies the
 * mapping PartnerConnectionSync applied when this was written, rather than
 * live models (casts, scopes, events) or the service, which may change.
 */
return new class () extends Migration {
    public function up(): void
    {
        if (Schema::hasTable('cashcow_stores')) {
            DB::table('cashcow_stores')->orderBy('id')->chunkById(500, function ($stores): void {
                foreach ($stores as $store) {
                    $linked = $store->workspace_id !== null && $store->status !== 'disconnected';

                    $this->upsert('cashcow', (string) $store->cashcow_store_id, [
                        'external_org_name' => $store->name,
                        'workspace_id' => $linked ? $store->workspace_id : null,
                        'owner_user_id' => $linked ? $store->linked_by : null,
                        'installed_by_name' => $store->owner_name,
                        'status' => match (true) {
                            $store->status === 'disconnected' => 'disconnected',
                            $linked => 'verified',
                            default => 'provisional',
                        },
                        'first_seen_at' => $store->created_at,
                        'verified_at' => $store->linked_at,
                        'disconnected_at' => $store->disconnected_at,
                        'last_seen_at' => $store->last_launch_at,
                    ]);
                }
            });
        }

        if (Schema::hasTable('morning_connections')) {
            // Deleted (disconnected) connections too.
            DB::table('morning_connections')->orderBy('id')->chunkById(500, function ($connections): void {
                foreach ($connections as $connection) {
                    $business = json_decode((string) ($connection->business ?? ''), true);
                    $business = is_array($business) ? $business : [];
                    $externalId = isset($business['id']) && is_scalar($business['id']) ? (string) $business['id'] : 'connection-' . $connection->id;
                    $trashed = $connection->deleted_at !== null;
                    $owner = $connection->workspace_id === null ? null : DB::table('user_workspace')
                        ->where('workspace_id', $connection->workspace_id)
                        ->where('role', 'admin')
                        ->orderBy('user_id')
                        ->value('user_id');

                    $this->upsert('morning', $externalId, [
                        'external_org_name' => isset($business['name']) && is_string($business['name']) ? $business['name'] : $connection->name,
                        'workspace_id' => $trashed ? null : $connection->workspace_id,
                        'owner_user_id' => $owner,
                        'status' => match (true) {
                            $trashed || $connection->status === 'revoked' => 'disconnected',
                            $connection->status === 'verified' => 'verified',
                            default => 'provisional',
                        },
                        'first_seen_at' => $connection->created_at,
                        'verified_at' => $connection->last_verified_at,
                        'disconnected_at' => $connection->deleted_at,
                        'last_error_at' => $connection->last_error_at,
                        'last_error_code' => $connection->last_error_code !== null ? mb_substr((string) $connection->last_error_code, 0, 64) : null,
                    ]);
                }
            });
        }
    }

    public function down(): void
    {
        DB::table('partner_connections')->whereIn('partner', ['cashcow', 'morning'])->delete();
    }

    /** One row per partner and external id; the first-time stamps keep their first value. */
    private function upsert(string $partner, string $externalId, array $values): void
    {
        $externalId = strtolower(trim($externalId));
        $now = now();
        $existing = DB::table('partner_connections')->where('partner', $partner)->where('external_org_id', $externalId)->first();

        if ($existing !== null) {
            foreach (['first_seen_at', 'verified_at'] as $first) {
                if ($existing->{$first} !== null) {
                    unset($values[$first]);
                }
            }
            DB::table('partner_connections')->where('id', $existing->id)->update($values + ['updated_at' => $now]);

            return;
        }

        DB::table('partner_connections')->insert(array_merge($values, [
            'partner' => $partner,
            'external_org_id' => $externalId,
            'first_seen_at' => $values['first_seen_at'] ?? $now,
            'session_version' => 1,
            'test_completions' => 0,
            'created_at' => $now,
            'updated_at' => $now,
        ]));
    }
};
