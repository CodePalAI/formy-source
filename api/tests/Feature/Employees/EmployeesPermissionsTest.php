<?php

use App\Models\Employees\EmployeeMemberRole;
use App\Models\User;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * Each product role reaches exactly its abilities (spec §3): a refused
 * ability is a 403 from the access middleware before any validation, and an
 * allowed one gets past it (to a 2xx, or a 422 for the empty body sent here).
 */

function employeesPermissionProbes(int $workspaceId, int $caseId, int $itemId, int $memberId): array
{
    $ids = ['workspace' => $workspaceId];
    $case = $ids + ['case' => $caseId];

    return [
        'view' => ['GET', route('employees.cases.show', $case)],
        'files' => ['GET', route('employees.review.queue', $ids)],
        'create' => ['POST', route('employees.cases.store', $ids)],
        'send' => ['POST', route('employees.cases.send', $case), ['channel' => 'copy']],
        'review' => ['POST', route('employees.items.approve', $case + ['item' => $itemId])],
        'settings' => ['PUT', route('employees.settings.update', $ids), ['brand_color' => 'nope']],
        'roles' => ['PUT', route('employees.members.update', $ids + ['member' => $memberId]), ['role' => 'nope']],
        'delete' => ['DELETE', route('employees.cases.destroy', $case)],
    ];
}

dataset('employee roles', [
    'manager' => [EmployeeMemberRole::MANAGER, User::ROLE_USER, ['view', 'files', 'create', 'send', 'review', 'settings', 'roles', 'delete']],
    'coordinator' => [EmployeeMemberRole::COORDINATOR, User::ROLE_USER, ['view', 'files', 'create', 'send']],
    'reviewer' => [EmployeeMemberRole::REVIEWER, User::ROLE_USER, ['view', 'files', 'review']],
    'viewer' => [EmployeeMemberRole::VIEWER, User::ROLE_USER, ['view']],
    'read-only member set to manager' => [EmployeeMemberRole::MANAGER, User::ROLE_READONLY, ['view']],
    'member with no role' => [null, User::ROLE_USER, ['view', 'files', 'create', 'send']],
]);

it('lets each role reach exactly its abilities', function (?string $role, string $workspaceRole, array $allowed) {
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner);
    $item = F::item($case, 'relatives');
    $member = F::member($this, $workspace, $workspaceRole, $role);
    F::login($this, $member);

    foreach (employeesPermissionProbes($workspace->id, $case->id, $item->id, $owner->id) as $ability => $probe) {
        [$method, $url] = $probe;
        $response = $this->json($method, $url, $probe[2] ?? []);

        if (in_array($ability, $allowed, true)) {
            expect($response->status())->not->toBe(403, "{$ability} should be allowed")
                ->toBeLessThan(500, "{$ability} should be handled");
        } else {
            $response->assertForbidden();
        }
    }
})->with('employee roles');

it('reports the abilities of the role on /access', function () {
    [, $workspace] = F::workspace($this);
    F::login($this, F::member($this, $workspace, User::ROLE_USER, EmployeeMemberRole::REVIEWER));

    $this->getJson(route('employees.access', ['workspace' => $workspace->id]))
        ->assertOk()
        ->assertJson([
            'enabled' => true,
            'role' => 'reviewer',
            'abilities' => [
                'view' => true, 'files' => true, 'review' => true,
                'create' => false, 'send' => false, 'settings' => false, 'roles' => false, 'delete' => false,
            ],
        ]);
});

it('leaves the files out of a viewer\'s case detail and list', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner);
    F::filedPage(F::item($case, 'bank'));

    $show = route('employees.cases.show', ['workspace' => $workspace->id, 'case' => $case->id]);
    $managerItem = collect($this->getJson($show)->assertOk()->json('items'))->firstWhere('document_type.key', 'bank');
    expect($managerItem)->toHaveKeys(['data', 'files', 'pages'])
        ->and($managerItem['pages'])->toHaveCount(1);

    F::login($this, F::member($this, $workspace, User::ROLE_USER, EmployeeMemberRole::VIEWER));
    $response = $this->getJson($show)->assertOk();

    expect($response->json('abilities.files'))->toBeFalse()
        ->and($response->json())->not->toHaveKeys(['unfiled_pages', 'bundles']);
    foreach ($response->json('items') as $item) {
        expect($item)->not->toHaveKeys(['data', 'files', 'pages']);
    }

    $row = $this->getJson(route('employees.cases.index', ['workspace' => $workspace->id]))->assertOk()->json('data.0');
    expect($row['id'])->toBe($case->id)
        ->and($row)->not->toHaveKeys(['phone', 'email']);

    $this->getJson(route('employees.review.queue', ['workspace' => $workspace->id]))->assertForbidden();
    $this->getJson(route('employees.cases.summary', ['workspace' => $workspace->id, 'case' => $case->id]))
        ->assertOk()
        ->assertJsonMissingPath('bank');
});

it('refuses the viewer the downloads', function () {
    if (! class_exists(\App\Http\Controllers\Employees\EmployeeDownloadController::class)) {
        $this->markTestSkipped('The download routes are served by the files half of the product.');
    }

    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner);
    $item = F::item($case, 'bank');
    F::login($this, F::member($this, $workspace, User::ROLE_USER, EmployeeMemberRole::VIEWER));

    $this->get(route('employees.items.download', ['workspace' => $workspace->id, 'case' => $case->id, 'item' => $item->id]))->assertForbidden();
    $this->get(route('employees.cases.download', ['workspace' => $workspace->id, 'case' => $case->id]))->assertForbidden();
});

it('lets only a manager change product roles, and never demotes the last manager', function () {
    [$owner, $workspace] = F::workspace($this);
    $member = F::member($this, $workspace);
    $url = fn (User $u) => route('employees.members.update', ['workspace' => $workspace->id, 'member' => $u->id]);

    $this->putJson($url($member), ['role' => 'reviewer'])
        ->assertOk()
        ->assertJsonPath('data.role', 'reviewer')
        ->assertJsonPath('data.role_source', 'explicit');

    $this->putJson($url($owner), ['role' => 'viewer'])->assertStatus(422);

    $readonly = F::member($this, $workspace, User::ROLE_READONLY);
    $this->putJson($url($readonly), ['role' => 'manager'])->assertStatus(422);

    $this->putJson(route('employees.members.update', ['workspace' => $workspace->id, 'member' => $this->createUser()->id]), ['role' => 'viewer'])
        ->assertNotFound();
});
