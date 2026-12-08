<?php

namespace App\Console\Commands\Employees;

use App\Models\User;
use App\Service\Audit\AuditLogger;
use App\Service\Employees\EmployeesAccess;
use App\Service\FeatureFlags\FeatureFlags;
use Illuminate\Console\Command;

/**
 * Give (or take back) the `employee_onboarding` account flag.
 *
 *   php artisan employees:grant-flag --user=owner@example.test
 *   php artisan employees:grant-flag --user=17 --revoke
 *   php artisan employees:grant-flag --user=owner@example.test --dry-run
 *
 * The flag opens employee onboarding in every workspace the account
 * administers. The admin panel refuses flags on Formy admin accounts; this
 * command changes any account it is named, staff included, which is how a
 * staff account that owns a demo workspace gets the product. Each change is
 * recorded in the audit log; a second run changes nothing.
 */
class EmployeesGrantFlagCommand extends Command
{
    protected $signature = 'employees:grant-flag
                            {--user=* : An account (id or email) to change, Formy staff included}
                            {--revoke : Take the flag back instead}
                            {--note= : Why, kept with the grant}
                            {--dry-run : Say what would change, and change nothing}';

    protected $description = 'Give (or take back) the employee_onboarding flag to named accounts.';

    public function handle(): int
    {
        $targets = array_values(array_filter(array_map('strval', (array) $this->option('user')), static fn (string $t) => trim($t) !== ''));
        if ($targets === []) {
            $this->error('Name at least one account with --user=<email or id>; nothing was changed.');

            return self::FAILURE;
        }

        $users = [];
        foreach ($targets as $target) {
            $user = ctype_digit(trim($target))
                ? User::query()->find((int) $target)
                : User::query()->where('email', strtolower(trim($target)))->first();
            if ($user === null) {
                $this->error("No account [{$target}]; nothing was changed.");

                return self::FAILURE;
            }
            $users[$user->id] = $user;
        }

        $enable = ! $this->option('revoke');
        $dryRun = (bool) $this->option('dry-run');
        $rows = [];

        foreach ($users as $user) {
            $rows[] = [$user->id, $user->email, $this->change($user, $enable, $dryRun)];
        }

        $this->table(['Account', 'Email', $dryRun ? 'Would' : 'Done'], $rows);

        return self::SUCCESS;
    }

    private function change(User $user, bool $enable, bool $dryRun): string
    {
        if (FeatureFlags::userHas($user, EmployeesAccess::FEATURE) === $enable) {
            return $enable ? 'already holds it' : 'does not hold it';
        }
        if ($dryRun) {
            return $enable ? 'grant' : 'revoke';
        }

        $note = $this->option('note') ?? 'Employee onboarding, named account';
        FeatureFlags::set($user, EmployeesAccess::FEATURE, $enable, null, $note);
        AuditLogger::record('user.feature_flag', [
            'actor' => null,
            'target' => $user,
            'summary' => $enable ? 'Feature flag enabled (console)' : 'Feature flag disabled (console)',
            'meta' => [
                'flag' => EmployeesAccess::FEATURE,
                'enabled' => $enable,
                'note' => $note,
                'named' => true,
                'staff' => (bool) $user->admin,
            ],
        ]);

        return $enable ? 'granted' : 'revoked';
    }
}
