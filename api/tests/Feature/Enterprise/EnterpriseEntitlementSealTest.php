<?php

use App\Models\Enterprise\EnterpriseCustomerWorkspace;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Enterprise\EnterpriseLinks;
use App\Service\Plans\NativeEntitlementChanges;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Tests\Support\EnterpriseFixtures;

/**
 * Signing, MCP and reminders trust a sealed entitlement until the facts
 * behind a workspace's plan change, and NativeEntitlementChanges decides that
 * by hashing those facts before and after every write. A contract adds facts
 * only for the workspaces linked to it. A workspace outside every contract
 * hashes exactly as it did before contracts existed, so its seal and revision
 * are untouched by this feature, and a contract changing never moves a
 * workspace it does not cover.
 */
beforeEach(function () {
    $this->customer = EnterpriseFixtures::customer();
    $this->owner = $this->createUser();
    $this->linked = $this->createUserWorkspace($this->owner);
    $this->outsider = $this->createUser();
    $this->outside = $this->createUserWorkspace($this->outsider);
});

/** @return array{hash: string, revision: int|null} */
function sealFacts(Workspace $workspace): array
{
    $changes = app(NativeEntitlementChanges::class);

    return (new ReflectionMethod($changes, 'snapshot'))->invoke($changes, [], [$workspace->id])['workspaces'][$workspace->id];
}

/** The hash NativeEntitlementChanges gave every workspace before contracts: its admin rows alone. */
function sealOwnersOnlyHash(Workspace $workspace): string
{
    $owners = DB::table('user_workspace')->where('workspace_id', $workspace->id)->where('role', 'admin')
        ->orderBy('id')->get()->map(fn ($row) => Arr::except((array) $row, ['updated_at']))->values()->all();

    return hash('sha256', json_encode($owners, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION));
}

function sealUserRevision(User $user): int
{
    return (int) DB::table('users')->where('id', $user->id)->value('entitlement_revision');
}

it('hashes a workspace outside every contract exactly as before contracts existed', function () {
    EnterpriseFixtures::activeContract($this->customer);
    EnterpriseFixtures::link($this->customer, $this->linked, $this->owner);

    $former = $this->createUserWorkspace($this->createUser());
    EnterpriseFixtures::link($this->customer, $former, $this->owner);
    app(EnterpriseLinks::class)->unlink(
        EnterpriseCustomerWorkspace::query()->where('workspace_id', $former->id)->firstOrFail(),
        $this->owner,
    );

    expect(sealFacts($this->outside)['hash'])->toBe(sealOwnersOnlyHash($this->outside))
        ->and(sealFacts($former)['hash'])->toBe(sealOwnersOnlyHash($former))
        ->and(sealFacts($this->linked)['hash'])->not->toBe(sealOwnersOnlyHash($this->linked));
});

it('moves only the linked workspace when its legacy contract changes', function () {
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $outside = sealFacts($this->outside);
    $linked = sealFacts($this->linked);
    $users = [sealUserRevision($this->owner), sealUserRevision($this->outsider)];

    $steps = [
        'link' => function () use ($lifecycle): void {
            $this->contract = $lifecycle->draft($this->customer);
            $this->contract->forceFill(['readiness_version' => null])->save();
            app(EnterpriseLinks::class)->link($this->customer, $this->linked, $this->owner);
        },
        'activate' => fn () => $lifecycle->activate($this->contract->fresh(), now()),
        'unlink' => fn () => app(EnterpriseLinks::class)->unlink(
            EnterpriseCustomerWorkspace::query()->where('workspace_id', $this->linked->id)->whereNull('unlinked_at')->firstOrFail(),
            $this->owner,
        ),
    ];
    $revision = $linked['revision'];
    foreach ($steps as $step => $write) {
        $write();
        $revision++;

        expect(sealFacts($this->linked)['revision'])->toBe($revision, "{$step} moves the linked workspace")
            ->and(sealFacts($this->outside))->toBe($outside, "{$step} leaves the other workspace alone")
            ->and([sealUserRevision($this->owner), sealUserRevision($this->outsider)])->toBe($users, "{$step} leaves the users alone");
    }

    expect(sealFacts($this->linked)['hash'])->toBe($linked['hash'])
        ->and(sealFacts($this->linked)['hash'])->toBe(sealOwnersOnlyHash($this->linked));
});
