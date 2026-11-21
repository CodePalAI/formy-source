<?php

use App\Models\CashCow\CashCowStore;
use App\Models\Morning\MorningConnection;
use App\Models\Partners\PartnerConnection;

/*
| CashCow stores and Morning connections show up as partner connections, so
| /admin can see every account a partner brought or connected in one place.
*/

it('mirrors a CashCow store from first launch through linking and disconnecting', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $store = CashCowStore::query()->create(['cashcow_store_id' => 4242, 'name' => 'חנות דוגמה', 'status' => 'active']);
    $mirror = PartnerConnection::query()->where('partner', 'cashcow')->where('external_org_id', '4242')->firstOrFail();
    expect($mirror->status)->toBe('provisional')->and($mirror->workspace_id)->toBeNull();

    $store->forceFill(['workspace_id' => $workspace->id, 'linked_by' => $user->id, 'linked_at' => now()])->save();
    expect($mirror->fresh()->status)->toBe('verified')
        ->and($mirror->fresh()->workspace_id)->toBe($workspace->id)
        ->and($mirror->fresh()->owner_user_id)->toBe($user->id);

    $store->forceFill(['workspace_id' => null, 'status' => 'disconnected', 'disconnected_at' => now()])->save();
    expect($mirror->fresh()->status)->toBe('disconnected')->and($mirror->fresh()->workspace_id)->toBeNull();
});

it('mirrors a Morning connection by its business', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $connection = MorningConnection::query()->create([
        'workspace_id' => $workspace->id, 'name' => 'Morning', 'environment' => 'sandbox',
        'status' => 'verified', 'business' => ['id' => 'BIZ-1', 'name' => 'עסק בדוגמה'], 'last_verified_at' => now(),
    ]);

    $mirror = PartnerConnection::query()->where('partner', 'morning')->firstOrFail();
    expect($mirror->external_org_id)->toBe('biz-1')
        ->and($mirror->external_org_name)->toBe('עסק בדוגמה')
        ->and($mirror->status)->toBe('verified')
        ->and($mirror->owner_user_id)->toBe($user->id);

    $connection->delete();
    expect($mirror->fresh()->status)->toBe('disconnected');
});

it('mirrors only after the partner\'s own write commits, and never a rolled-back one', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $mirrored = fn () => PartnerConnection::query()->where('partner', 'morning')->exists();

    \Illuminate\Support\Facades\DB::transaction(function () use ($workspace, $mirrored) {
        MorningConnection::query()->create([
            'workspace_id' => $workspace->id, 'name' => 'Morning', 'environment' => 'sandbox',
            'status' => 'verified', 'business' => ['id' => 'BIZ-2', 'name' => 'עסק'], 'last_verified_at' => now(),
        ]);
        // Nothing of the mirror runs inside the partner's transaction.
        expect($mirrored())->toBeFalse();
    });
    expect($mirrored())->toBeTrue();

    try {
        \Illuminate\Support\Facades\DB::transaction(function () use ($workspace) {
            CashCowStore::query()->create(['cashcow_store_id' => 777, 'name' => 'חנות', 'status' => 'active', 'workspace_id' => $workspace->id]);
            throw new RuntimeException('rolled back');
        });
    } catch (RuntimeException) {
    }
    expect(PartnerConnection::query()->where('partner', 'cashcow')->exists())->toBeFalse();
});

it('never fails the partner\'s own write when the mirror fails', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $failing = true;
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$failing) {
        if ($failing && str_contains($query->sql, 'insert into "partner_connections"')) {
            $failing = false;
            throw new RuntimeException('mirror failed');
        }
    });

    $store = \Illuminate\Support\Facades\DB::transaction(fn () => CashCowStore::query()->create([
        'cashcow_store_id' => 778, 'name' => 'חנות', 'status' => 'active', 'workspace_id' => $workspace->id,
    ]));

    expect($store->exists)->toBeTrue()
        ->and(CashCowStore::query()->whereKey($store->id)->exists())->toBeTrue();
});
