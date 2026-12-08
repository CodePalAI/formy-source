<?php

use App\Models\User;
use App\Service\Employees\EmployeesAccess;
use App\Service\FeatureFlags\FeatureFlags;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * The product is a private pilot behind the `employee_onboarding` account
 * flag: without it every console route and every portal route answers 404,
 * and `/access` says only `{enabled: false}`.
 */

function employeesConsoleRoutes(int $workspaceId, int $caseId, int $itemId): array
{
    $ids = ['workspace' => $workspaceId];
    $case = $ids + ['case' => $caseId];
    $item = $case + ['item' => $itemId];

    return [
        ['GET', route('employees.overview', $ids)],
        ['GET', route('employees.cases.index', $ids)],
        ['GET', route('employees.cases.show', $case)],
        ['GET', route('employees.cases.summary', $case)],
        ['GET', route('employees.events.index', $ids)],
        ['GET', route('employees.settings.show', $ids)],
        ['GET', route('employees.document-types.index', $ids)],
        ['GET', route('employees.contract-types.index', $ids)],
        ['GET', route('employees.members.index', $ids)],
        ['GET', route('employees.review.queue', $ids)],
        ['POST', route('employees.cases.store', $ids)],
        ['PATCH', route('employees.cases.update', $case)],
        ['POST', route('employees.cases.bulk.parse', $ids)],
        ['POST', route('employees.cases.bulk.store', $ids)],
        ['POST', route('employees.cases.remind-many', $ids)],
        ['POST', route('employees.cases.send', $case)],
        ['POST', route('employees.cases.remind', $case)],
        ['POST', route('employees.cases.links.revoke', $case)],
        ['POST', route('employees.items.approve', $item)],
        ['POST', route('employees.items.reject', $item)],
        ['POST', route('employees.items.reopen', $item)],
        ['DELETE', route('employees.cases.destroy', $case)],
        ['PUT', route('employees.settings.update', $ids)],
        ['POST', route('employees.document-types.store', $ids)],
        ['POST', route('employees.contract-types.store', $ids)],
        ['PUT', route('employees.members.update', $ids + ['member' => 1])],
    ];
}

function employeesPortalRoutes(string $token, int $itemId): array
{
    $routes = [
        ['GET', route('employee-portal.show', ['token' => $token])],
        ['GET', route('employee-portal.contract', ['token' => $token])],
        ['POST', route('employee-portal.items.draft', ['token' => $token, 'item' => $itemId])],
        ['POST', route('employee-portal.items.submit', ['token' => $token, 'item' => $itemId])],
    ];

    // The file routes are served by the files half of the product.
    if (class_exists(\App\Http\Controllers\Employees\EmployeePortalFileController::class)) {
        $file = '00000000-0000-4000-8000-000000000000';
        $routes[] = ['POST', route('employee-portal.items.files.store', ['token' => $token, 'item' => $itemId])];
        $routes[] = ['POST', route('employee-portal.bundle.store', ['token' => $token])];
        $routes[] = ['GET', route('employee-portal.files.show', ['token' => $token, 'file' => $file])];
        $routes[] = ['DELETE', route('employee-portal.files.destroy', ['token' => $token, 'file' => $file])];
        $routes[] = ['POST', route('employee-portal.bundle.confirm', ['token' => $token, 'file' => $file])];
    }

    return $routes;
}

beforeEach(function () {
    config(['employees.portal.misses_per_minute' => 1000]);
});

it('answers only enabled:false on /access when the workspace lacks the flag', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->actingAsUser($user);

    $this->getJson(route('employees.access', ['workspace' => $workspace->id]))
        ->assertOk()
        ->assertExactJson(['enabled' => false]);
});

it('hides every console route behind 404 without the flag', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::case($workspace, $owner);
    $item = F::item($case, 'relatives');
    FeatureFlags::set($owner, EmployeesAccess::FEATURE, false);

    foreach (employeesConsoleRoutes($workspace->id, $case->id, $item->id) as [$method, $url]) {
        $this->json($method, $url)->assertNotFound();
    }
});

it('hides every portal route behind 404 once the workspace loses the flag', function () {
    [$owner, $workspace] = F::workspace($this);
    $case = F::sent(F::case($workspace, $owner));
    $item = F::item($case, 'relatives');
    $token = F::token($case);

    $this->getJson(route('employee-portal.show', ['token' => $token]))->assertOk();

    FeatureFlags::set($owner, EmployeesAccess::FEATURE, false);

    foreach (employeesPortalRoutes($token, $item->id) as [$method, $url]) {
        $this->json($method, $url)->assertNotFound()->assertExactJson(['message' => 'not_found']);
    }
});

it('refuses a non-member with 403', function () {
    [, $workspace] = F::workspace($this);
    F::login($this, $this->createUser());

    $this->getJson(route('employees.access', ['workspace' => $workspace->id]))->assertForbidden();
    $this->getJson(route('employees.overview', ['workspace' => $workspace->id]))->assertForbidden();
    $this->getJson(route('employees.cases.index', ['workspace' => $workspace->id]))->assertForbidden();
});

it('gives a staff admin without the flag the same 404', function () {
    $admin = User::factory()->create(['email' => 'staff-admin@example.test']);
    config(['opnform.admin_emails' => [$admin->email]]);
    $workspace = $this->createUserWorkspace($admin);
    $this->actingAsUser($admin);

    $this->getJson(route('employees.access', ['workspace' => $workspace->id]))->assertExactJson(['enabled' => false]);
    $this->getJson(route('employees.overview', ['workspace' => $workspace->id]))->assertNotFound();
    $this->getJson(route('employees.cases.index', ['workspace' => $workspace->id]))->assertNotFound();
});

it('opens the product with the flag and reports the role', function () {
    [, $workspace] = F::workspace($this);

    $this->getJson(route('employees.access', ['workspace' => $workspace->id]))
        ->assertOk()
        ->assertJson([
            'enabled' => true,
            'role' => 'manager',
            'workspace_id' => $workspace->id,
            'abilities' => ['view' => true, 'settings' => true, 'roles' => true, 'delete' => true],
        ]);
    $this->getJson(route('employees.overview', ['workspace' => $workspace->id]))->assertOk();
});

it('answers an unknown portal token with the same 404', function () {
    $this->getJson(route('employee-portal.show', ['token' => str_repeat('a', 48)]))
        ->assertNotFound()
        ->assertExactJson(['message' => 'not_found']);
});
