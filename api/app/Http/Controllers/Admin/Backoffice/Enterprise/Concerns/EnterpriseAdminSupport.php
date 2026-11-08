<?php

namespace App\Http\Controllers\Admin\Backoffice\Enterprise\Concerns;

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Service\Admin\AdminAuditLogger;
use App\Services\Evidence\StepUp\StepUpService;
use Illuminate\Http\Request;

/**
 * What every enterprise backoffice controller shares: finding the customer
 * by id or slug, the security-key step-up on money and destructive changes,
 * and the audit line every write leaves.
 */
trait EnterpriseAdminSupport
{
    protected function customer(string|int $customer): EnterpriseCustomer
    {
        $value = (string) $customer;

        return ctype_digit($value)
            ? EnterpriseCustomer::query()->findOrFail((int) $value)
            : EnterpriseCustomer::query()->where('slug', $value)->firstOrFail();
    }

    /**
     * Refuse unless the caller stepped up with a security key for this
     * purpose, this target and this exact body. The client sends `target`
     * in the body (`contract:5`), so a step-up for one contract cannot be
     * spent on another.
     */
    protected function requireStepUp(Request $request, string $purpose, string $target): void
    {
        if (! (bool) config('enterprise.require_step_up', true)) {
            return;
        }

        $service = app(StepUpService::class);
        $body = $service->bodyPayload($request);
        if (($body['target'] ?? null) !== $target) {
            abort(response()->json([
                'code' => 'step_up_required',
                'purpose' => $purpose,
                'target' => $target,
            ], 403));
        }

        $service->consume($request, $purpose, $body);
    }

    /**
     * @param  array<string, mixed>  $meta
     */
    protected function audit(string $action, EnterpriseCustomer $customer, ?string $summary = null, array $meta = [], ?EnterpriseContract $contract = null): void
    {
        AdminAuditLogger::log(
            $action,
            targetType: $customer,
            summary: $summary,
            meta: array_filter([
                'customer_id' => $customer->id,
                'customer_slug' => $customer->slug,
                'contract_id' => $contract?->id,
            ], static fn ($value) => $value !== null) + $meta,
        );
    }

    /** The fields a request is allowed to leave out of an audit line. */
    protected static function auditable(array $values): array
    {
        unset($values['step_up_id'], $values['target']);

        return $values;
    }
}
