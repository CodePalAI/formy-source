<?php

use App\Models\AdminAuditLog;
use App\Service\Employees\EmployeesAccess;
use App\Service\FeatureFlags\FeatureFlags;
use Illuminate\Support\Facades\Artisan;

/*
 * `employees:grant-flag` opens the pilot to named accounts (Formy staff
 * included, for demo workspaces): once, audited, and reversible.
 */

it('gives the flag to a named account, once and audited, and the product opens', function () {
    $owner = $this->createUser(['email' => 'hr@gan.test']);
    $workspace = $this->createUserWorkspace($owner);
    $holds = fn () => FeatureFlags::userHas($owner->fresh(), EmployeesAccess::FEATURE);
    $audits = fn () => AdminAuditLog::query()->where('action', 'user.feature_flag')->where('target_id', (string) $owner->id);

    $this->actingAsUser($owner);
    $this->getJson(route('employees.access', ['workspace' => $workspace->id]))->assertOk()->assertExactJson(['enabled' => false]);

    expect(Artisan::call('employees:grant-flag', ['--user' => ['HR@Gan.test'], '--note' => 'Gan pilot']))->toBe(0);
    expect(Artisan::output())->toContain('hr@gan.test')->toContain('granted')
        ->and($holds())->toBeTrue()
        ->and($audits()->count())->toBe(1)
        ->and($audits()->first()->meta)->toMatchArray([
            'flag' => 'employee_onboarding', 'enabled' => true, 'note' => 'Gan pilot', 'named' => true, 'staff' => false,
        ]);

    $this->getJson(route('employees.access', ['workspace' => $workspace->id]))->assertOk()->assertJsonPath('enabled', true);

    // A second run changes nothing.
    expect(Artisan::call('employees:grant-flag', ['--user' => [(string) $owner->id]]))->toBe(0);
    expect(Artisan::output())->toContain('already holds it')
        ->and($audits()->count())->toBe(1);
});

it('takes the flag back', function () {
    $owner = $this->createUser(['email' => 'hr@gan.test']);
    Artisan::call('employees:grant-flag', ['--user' => [(string) $owner->id]]);

    expect(Artisan::call('employees:grant-flag', ['--user' => ['hr@gan.test'], '--revoke' => true]))->toBe(0);
    expect(Artisan::output())->toContain('revoked')
        ->and(FeatureFlags::userHas($owner->fresh(), EmployeesAccess::FEATURE))->toBeFalse()
        ->and(AdminAuditLog::query()->where('action', 'user.feature_flag')->latest('id')->first()->meta)->toMatchArray(['enabled' => false]);

    Artisan::call('employees:grant-flag', ['--user' => ['hr@gan.test'], '--revoke' => true]);
    expect(Artisan::output())->toContain('does not hold it')
        ->and(AdminAuditLog::query()->where('action', 'user.feature_flag')->count())->toBe(2);
});

it('changes Formy staff when named, and says so', function () {
    config(['opnform.admin_emails' => ['tomer@formy.test']]);
    $staff = $this->createUser(['email' => 'tomer@formy.test']);

    expect(Artisan::call('employees:grant-flag', ['--user' => ['tomer@formy.test']]))->toBe(0)
        ->and(FeatureFlags::userHas($staff->fresh(), EmployeesAccess::FEATURE))->toBeTrue()
        ->and(AdminAuditLog::query()->where('action', 'user.feature_flag')->sole()->meta)->toMatchArray(['staff' => true]);
});

it('changes nothing on a dry run', function () {
    $owner = $this->createUser(['email' => 'hr@gan.test']);

    expect(Artisan::call('employees:grant-flag', ['--user' => ['hr@gan.test'], '--dry-run' => true]))->toBe(0);
    expect(Artisan::output())->toContain('Would')->toContain('grant')
        ->and(FeatureFlags::userHas($owner->fresh(), EmployeesAccess::FEATURE))->toBeFalse()
        ->and(AdminAuditLog::query()->where('action', 'user.feature_flag')->exists())->toBeFalse();
});

it('refuses without a named account, or with an unknown one, and changes nobody', function () {
    $owner = $this->createUser(['email' => 'hr@gan.test']);

    expect(Artisan::call('employees:grant-flag'))->toBe(1);
    expect(Artisan::output())->toContain('--user');

    expect(Artisan::call('employees:grant-flag', ['--user' => ['hr@gan.test', 'nobody@gan.test']]))->toBe(1);
    expect(Artisan::output())->toContain('nobody@gan.test')
        ->and(FeatureFlags::userHas($owner->fresh(), EmployeesAccess::FEATURE))->toBeFalse()
        ->and(AdminAuditLog::query()->where('action', 'user.feature_flag')->exists())->toBeFalse();
});
