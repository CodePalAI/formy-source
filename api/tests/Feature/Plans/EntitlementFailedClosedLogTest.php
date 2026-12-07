<?php

use App\Models\Workspace;
use App\Service\Employees\EmployeesAccess;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

it('logs a feature check that an entitlement failure turned into "no", with ids only', function () {
    Log::spy();
    $workspace = new class extends Workspace {
        public function hasFeature(string $feature): bool
        {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
    };
    $workspace->id = 4242;

    expect(app(EmployeesAccess::class)->workspaceEnabled($workspace))->toBeFalse();

    Log::shouldHaveReceived('warning')->once()->withArgs(function (string $message, array $context) {
        return $message === 'Entitlement check failed closed.'
            && is_int($context['transaction_level'] ?? null)
            && array_diff_key($context, ['transaction_level' => true]) === [
                'site' => 'employees_access',
                'feature' => EmployeesAccess::FEATURE,
                'workspace_id' => 4242,
                'failure' => 'IncompatiblePrefix',
            ];
    });
});

it('reports the transaction depth the guard refused in', function () {
    Log::spy();

    DB::transaction(function () {
        (new EntitlementException(EntitlementFailure::IncompatiblePrefix))
            ->logFailedClosed('annual_report_sms', 'phone_delivery', 7);
    });

    Log::shouldHaveReceived('warning')->once()->withArgs(
        fn (string $message, array $context) => $context['site'] === 'annual_report_sms'
            && $context['workspace_id'] === 7
            && $context['transaction_level'] >= 1
    );
});
