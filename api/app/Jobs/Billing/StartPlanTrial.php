<?php

namespace App\Jobs\Billing;

use App\Jobs\Middleware\DeferWhileEntitlementWritesFrozen;
use App\Models\Forms\Form;
use App\Service\Plans\EntitlementWritesFrozen;
use App\Service\Plans\PlanTrialService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\Log;

/**
 * Starts the signature-form trial for the form's owner, off the request that
 * published the form.
 *
 * Queued, and only after the form's transaction commits, for three reasons.
 * A rolled-back save must never start a trial. The grant is an entitlement
 * write, which refuses to nest inside another entitlement write or an open
 * transaction, and a form can be saved inside either. And the welcome email
 * has no business adding latency to Publish.
 *
 * Failures are reported, not retried: {@see PlanTrialService::startForForm()}
 * re-checks eligibility and is safe to run again, but a trial that did not
 * start is a missed nudge, not lost data, and a sync queue would otherwise
 * surface the exception on the form save itself. The one exception is a
 * re-seal's entitlement write freeze: that trial is put back on the queue to
 * start once the freeze lifts (DeferWhileEntitlementWritesFrozen).
 */
class StartPlanTrial implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public int $tries = 1;

    public function __construct(public readonly int $formId)
    {
        $this->afterCommit();
    }

    public function middleware(): array
    {
        return [new DeferWhileEntitlementWritesFrozen()];
    }

    public function handle(PlanTrialService $trials): void
    {
        try {
            $form = Form::find($this->formId);
            if ($form) {
                $trials->startForForm($form);
            }
        } catch (EntitlementWritesFrozen $frozen) {
            throw $frozen;
        } catch (\Throwable $e) {
            Log::error('plan_trial.start_failed', ['form_id' => $this->formId, 'error' => $e->getMessage()]);
            report($e);
        }
    }
}
