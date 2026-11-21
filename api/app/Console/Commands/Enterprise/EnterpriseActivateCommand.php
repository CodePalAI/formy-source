<?php

namespace App\Console\Commands\Enterprise;

use App\Models\AdminAuditLog;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\User;
use App\Service\Audit\AuditLogger;
use App\Service\Enterprise\EnterpriseAlerts;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Validation\ValidationException;

/**
 * Start an enterprise customer's drafted contract after readiness approval.
 *
 *   php artisan formy:enterprise:activate btl --po=4500012345
 *   php artisan formy:enterprise:activate btl --starts=2026-11-01 --po=4500012345
 *
 * The term runs from the start of `--starts` (the drafted start, or today,
 * by default) for the contract's months, unless `--ends` says otherwise. A
 * day starts at midnight UTC, as it does when the backoffice activates. From
 * then on the customer's linked workspaces are on the contract.
 */
class EnterpriseActivateCommand extends Command
{
    protected $signature = 'formy:enterprise:activate
                            {customer : The customer\'s slug or id}
                            {--starts= : First day of the term, YYYY-MM-DD (default today)}
                            {--ends= : Day the term ends, YYYY-MM-DD (default after the contract\'s months)}
                            {--po= : The customer\'s purchase order number}
                            {--by= : Email of the staff member doing this, for the audit log}';

    protected $description = 'Activate an enterprise contract after its commercial readiness is approved';

    public function handle(EnterpriseContractLifecycle $lifecycle): int
    {
        $value = (string) $this->argument('customer');
        $customer = ctype_digit($value)
            ? EnterpriseCustomer::query()->find((int) $value)
            : EnterpriseCustomer::query()->where('slug', strtolower(trim($value)))->first();
        if ($customer === null) {
            $this->error("No enterprise customer [{$value}].");

            return self::FAILURE;
        }

        $actor = null;
        if (($by = trim((string) $this->option('by'))) !== '') {
            $actor = User::query()->whereRaw('LOWER(email) = ?', [mb_strtolower($by)])->first();
            if ($actor === null) {
                $this->error("No user with the email {$by} (--by).");

                return self::FAILURE;
            }
        }

        /** @var EnterpriseContract|null $contract */
        $contract = $customer->contracts()->where('status', EnterpriseContract::STATUS_DRAFT)->latest('id')->first();
        if ($contract === null) {
            $this->error("{$customer->name} has no drafted contract to activate.");

            return self::FAILURE;
        }

        $starts = $this->date('starts');
        $ends = $this->date('ends');
        if ($starts === false || $ends === false) {
            return self::FAILURE;
        }
        $starts ??= $contract->starts_at === null ? CarbonImmutable::now('UTC')->startOfDay() : null;

        try {
            $contract = $lifecycle->activate($contract, $starts, $ends, $actor, $this->option('po'));
        } catch (ValidationException $exception) {
            foreach (collect($exception->errors())->flatten() as $error) {
                $this->error((string) $error);
            }

            return self::FAILURE;
        }

        AuditLogger::record('enterprise.contract.activate', [
            'category' => AdminAuditLog::CATEGORY_ADMIN,
            'actor' => $actor,
            'target' => $customer,
            'summary' => "Enterprise contract activated for {$customer->name} (console)",
            'meta' => [
                'customer_id' => $customer->id,
                'customer_slug' => $customer->slug,
                'contract_id' => $contract->id,
                'starts_at' => $contract->starts_at?->toIso8601String(),
                'ends_at' => $contract->ends_at?->toIso8601String(),
                'po_number' => $contract->po_number,
                'readiness_version' => $contract->readiness_version,
                'activation_readiness' => $contract->activation_readiness,
                'source' => 'console',
            ],
        ]);

        $this->info(sprintf(
            'Contract #%d of %s is active from %s through %s (%s). Linked workspaces: %d.',
            $contract->id,
            $customer->name,
            $contract->starts_at?->copy()->utc()->format('d.m.Y'),
            $contract->ends_at === null ? '-' : EnterpriseAlerts::lastDay($contract->ends_at),
            $contract->phase(),
            count($customer->liveWorkspaceIds()),
        ));

        return self::SUCCESS;
    }

    /** A date option as the start of that day (UTC); null when absent, false when invalid. */
    private function date(string $option): CarbonImmutable|null|false
    {
        $value = trim((string) $this->option($option));
        if ($value === '') {
            return null;
        }

        if (preg_match('/\A\d{4}-\d{2}-\d{2}\z/', $value) !== 1) {
            $this->error("--{$option} must be a date like 2026-11-01.");

            return false;
        }

        try {
            $date = CarbonImmutable::createFromFormat('!Y-m-d', $value, 'UTC');
        } catch (\Throwable) {
            $date = false;
        }

        if ($date === false || $date->format('Y-m-d') !== $value) {
            $this->error("--{$option} must be a date like 2026-11-01.");

            return false;
        }

        return $date;
    }
}
