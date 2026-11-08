<?php

use App\Models\CashCow\CashCowStore;
use App\Models\Morning\MorningConnection;
use App\Models\Partners\PartnerConnection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

/*
| The one-time backfill of partner connections from CashCow stores and
| Morning connections that existed before them. It reads the partners'
| rows with the query builder only, so it means the same thing whenever it
| runs, and lands where the live mirror (PartnerConnectionSync) would.
*/

function backfillPartnerConnections(): void
{
    (require base_path('database/migrations/2026_10_24_200400_backfill_partner_connections.php'))->up();
}

it('backfills CashCow stores and Morning connections, deleted ones included, as the live mirror would', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);

    Model::withoutEvents(function () use ($workspace, $owner) {
        CashCowStore::query()->create(['cashcow_store_id' => 5001, 'name' => 'חנות מקושרת', 'status' => 'active', 'owner_name' => 'דנה',
            'workspace_id' => $workspace->id, 'linked_by' => $owner->id, 'linked_at' => now()->subDays(3)]);
        CashCowStore::query()->create(['cashcow_store_id' => 5002, 'name' => 'חנות שהתנתקה', 'status' => 'disconnected',
            'workspace_id' => $workspace->id, 'disconnected_at' => now()->subDay()]);
        MorningConnection::query()->create(['workspace_id' => $workspace->id, 'name' => 'Morning', 'environment' => 'sandbox',
            'status' => 'verified', 'business' => ['id' => 'BIZ-9', 'name' => 'עסק בדוגמה'], 'last_verified_at' => now()]);
        MorningConnection::query()->create(['workspace_id' => $workspace->id, 'name' => 'ישן', 'environment' => 'sandbox',
            'status' => 'revoked', 'business' => []])->delete();
    });
    expect(PartnerConnection::query()->count())->toBe(0);

    backfillPartnerConnections();
    backfillPartnerConnections(); // and again: nothing doubles

    $rows = PartnerConnection::query()->orderBy('id')->get()->keyBy(fn ($row) => $row->partner . ':' . $row->external_org_id);
    expect($rows)->toHaveCount(4)
        ->and($rows['cashcow:5001']->status)->toBe('verified')
        ->and($rows['cashcow:5001']->workspace_id)->toBe($workspace->id)
        ->and($rows['cashcow:5001']->owner_user_id)->toBe($owner->id)
        ->and($rows['cashcow:5001']->installed_by_name)->toBe('דנה')
        ->and($rows['cashcow:5002']->status)->toBe('disconnected')
        ->and($rows['cashcow:5002']->workspace_id)->toBeNull()
        ->and($rows['morning:biz-9']->status)->toBe('verified')
        ->and($rows['morning:biz-9']->external_org_name)->toBe('עסק בדוגמה')
        ->and($rows['morning:biz-9']->owner_user_id)->toBe($owner->id)
        ->and($rows->first(fn ($row) => str_starts_with($row->external_org_id, 'connection-'))?->status)->toBe('disconnected');
});

it('reads no live model and no mirror service', function () {
    $source = (string) file_get_contents(base_path('database/migrations/2026_10_24_200400_backfill_partner_connections.php'));

    expect($source)->not->toContain('use App\\')
        ->not->toContain('PartnerConnectionSync::')
        ->not->toMatch('/\\b[A-Z]\\w+::(query|withTrashed|create|each)\\(/');
});
