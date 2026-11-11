<?php

namespace Tests\Support;

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseCustomerUser;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseLinks;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * Enterprise customers, contracts and links for feature tests, made the way
 * the backoffice makes them: through the lifecycle and the links service.
 */
final class EnterpriseFixtures
{
    /** @param  array<string, mixed>  $attributes */
    public static function customer(array $attributes = []): EnterpriseCustomer
    {
        static $sequence = 0;
        $sequence++;

        return EnterpriseCustomer::query()->create($attributes + [
            'slug' => 'org-' . $sequence . '-' . substr(md5((string) microtime(true)), 0, 6),
            'name' => 'ארגון בדיקה ' . $sequence,
            'status' => EnterpriseCustomer::STATUS_ACTIVE,
        ]);
    }

    /**
     * A pre-readiness contract with historically purchased messaging. New
     * readiness/default tests must draft through the lifecycle themselves.
     *
     * @param  array<string, mixed>  $attributes
     */
    public static function activeContract(EnterpriseCustomer $customer, array $attributes = [], ?CarbonInterface $startsAt = null, ?CarbonInterface $endsAt = null): EnterpriseContract
    {
        $lifecycle = app(EnterpriseContractLifecycle::class);
        $attributes['features'] = array_replace(
            ['document_studio' => true, 'sms' => true, 'whatsapp' => true, 'activity_log' => true],
            $attributes['features'] ?? [],
        );
        $attributes['quotas'] = array_replace(
            ['ai_units' => 5000, 'messages' => 6000, 'responses_per_month' => 10000, 'hours' => 20, 'support_hours' => null],
            $attributes['quotas'] ?? [],
        );
        $historicalQuotas = $attributes['quotas'];
        if ($historicalQuotas['support_hours'] === null) {
            unset($historicalQuotas['support_hours']);
        }
        unset($attributes['quotas']);
        $attributes['payment_terms'] ??= 'net_30';
        $contract = $lifecycle->draft($customer, $attributes + ['quote_number' => 'TEST-' . $customer->id]);
        $contract->forceFill(['readiness_version' => null, 'readiness' => null, 'quotas' => $historicalQuotas])->save();
        $start = CarbonImmutable::instance($startsAt ?? now()->subDays(10));
        $contract = $lifecycle->activate($contract, $start, $endsAt ?? $start->addYearNoOverflow());
        app(EnterpriseContracts::class)->forgetAll();

        return $contract;
    }

    public static function link(EnterpriseCustomer $customer, Workspace $workspace, ?User $by = null): void
    {
        app(EnterpriseLinks::class)->link($customer, $workspace, $by);
        app(EnterpriseContracts::class)->forgetWorkspaces([$workspace->id]);
    }

    public static function customerAdmin(EnterpriseCustomer $customer, User $user, bool $receivesAlerts = true): EnterpriseCustomerUser
    {
        return EnterpriseCustomerUser::query()->create([
            'enterprise_customer_id' => $customer->id,
            'user_id' => $user->id,
            'role' => EnterpriseCustomerUser::ROLE_ADMIN,
            'receives_alerts' => $receivesAlerts,
            'receives_reports' => true,
        ]);
    }

    /** Add a member to a workspace with a role (admin, user or readonly). */
    public static function addMember(Workspace $workspace, User $user, string $role = 'user'): void
    {
        $workspace->users()->syncWithoutDetaching([$user->id => ['role' => $role]]);
        $workspace->flush();
    }
}
