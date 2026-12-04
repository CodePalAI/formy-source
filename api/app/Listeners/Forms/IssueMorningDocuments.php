<?php

namespace App\Listeners\Forms;

use App\Events\Forms\FormSubmitted;
use App\Jobs\Morning\IssueMorningDocumentJob;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningDocumentIssuance;
use App\Service\Forms\FormLogicConditionChecker;
use App\Service\Morning\Config\MorningIntegrationSettings;
use App\Service\Morning\MorningAvailability;
use App\Service\Morning\MorningPauseNotifier;
use App\Service\Morning\MorningTelemetry;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Database\QueryException;
use Illuminate\Queue\InteractsWithQueue;

/**
 * Records exactly one issuance row per (Morning integration, submission), then
 * hands off to a job that may write to the provider.
 *
 * This listener never talks to Morning. Its only job is to make the decision
 * to issue durable and unique *before* anything irreversible happens, so a
 * redelivered event finds the row already there instead of starting a second
 * document.
 */
class IssueMorningDocuments implements ShouldBeEncrypted, ShouldQueue
{
    use InteractsWithQueue;

    /**
     * Safe to retry: every path either inserts a row that does not exist yet
     * or finds one that does. Unlike NotifyFormSubmission, a re-run cannot
     * duplicate an external side effect, because there are none here.
     */
    public int $tries = 3;

    public function handle(FormSubmitted $event): void
    {
        $submissionId = $event->data['submission_id'] ?? null;

        // The install-wide question, not the raw kill switch: an account
        // granted the Morning feature flag reaches past that switch, and
        // bailing out here on the switch alone would leave the granted
        // customer with a configurable, active integration that silently
        // records nothing — not even a skipped row to reprocess later. The
        // per-workspace entitlement gate below is still the authority on who
        // may actually be issued a document.
        if (!$submissionId || !MorningAvailability::deploymentEnabledForAnyone()) {
            return;
        }

        $submission = FormSubmission::query()
            ->where('form_id', $event->form->id)
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->find($submissionId);

        if (!$submission) {
            return;
        }

        $integrations = $event->form->integrations()
            ->where('status', FormIntegration::STATUS_ACTIVE)
            ->where('integration_id', MorningAvailability::INTEGRATION_ID)
            ->get();

        if ($integrations->isEmpty()) {
            return;
        }

        // Now that this form is known to want Morning, ask the per-workspace
        // question. Deliberately narrower than `isAvailable()`: the allowlist
        // and the plan produce a paused row an admin can reprocess later,
        // whereas a workspace on an install where Morning is switched off and
        // holds no grant must leave no trace at all — otherwise flipping the
        // kill switch during an incident would start writing paused rows for
        // every other customer, and they would be waiting to be reprocessed
        // once it came back on.
        if (!MorningAvailability::deploymentAllows($event->form->workspace)) {
            return;
        }

        foreach ($integrations as $integration) {
            $this->record($event, $integration, $submission);
        }
    }

    private function record(
        FormSubmitted $event,
        FormIntegration $integration,
        FormSubmission $submission,
    ): void {
        $settings = MorningIntegrationSettings::fromArray($integration->data);

        $issuance = $this->firstOrCreateRow($integration, $submission, $event, $settings);

        if ($issuance === null || $issuance->state !== MorningDocumentIssuance::STATE_PENDING) {
            // Already recorded by an earlier delivery. Whatever happened to it
            // is that row's business now.
            return;
        }

        if (!$this->logicPasses($integration, $event->data)) {
            $issuance->update([
                'state' => MorningDocumentIssuance::STATE_SKIPPED_LOGIC,
            ]);

            app(MorningTelemetry::class)->issuance(MorningTelemetry::SKIPPED_LOGIC, $issuance);

            return;
        }

        // Entitlement is captured here as well as inside the job. A workspace
        // that lost Unlimited keeps a record of the work it would have done,
        // so an admin can review and reprocess it deliberately after
        // upgrading — never automatically.
        if (!MorningAvailability::isAvailable($event->form->workspace)) {
            $issuance->update([
                'state' => MorningDocumentIssuance::STATE_SKIPPED_PLAN,
                'review_reason' => 'plan_paused',
            ]);

            // Once per downgrade episode, not once per submission.
            app(MorningPauseNotifier::class)->notifyOnce($event->form->workspace);
            app(MorningTelemetry::class)->issuance(MorningTelemetry::SKIPPED_PLAN, $issuance);

            return;
        }

        app(MorningTelemetry::class)->issuance(MorningTelemetry::CANDIDATE, $issuance);

        IssueMorningDocumentJob::dispatch($issuance->id);
    }

    private function firstOrCreateRow(
        FormIntegration $integration,
        FormSubmission $submission,
        FormSubmitted $event,
        MorningIntegrationSettings $settings,
    ): ?MorningDocumentIssuance {
        $existing = MorningDocumentIssuance::query()
            ->where('form_integration_id', $integration->id)
            ->where('form_submission_id', $submission->id)
            ->first();

        if ($existing) {
            return $existing;
        }

        try {
            return MorningDocumentIssuance::create([
                'form_integration_id' => $integration->id,
                'form_submission_id' => $submission->id,
                'workspace_id' => $event->form->workspace_id,
                'morning_connection_id' => $settings->connectionId,
                'state' => MorningDocumentIssuance::STATE_PENDING,
                'document_type' => $settings->documentType,
            ]);
        } catch (QueryException $e) {
            // Lost the insert race. The winner owns the work; this delivery
            // must not start a parallel one.
            app(MorningTelemetry::class)->record(MorningTelemetry::DUPLICATE_SUPPRESSED, [
                'form_integration_id' => $integration->id,
                'form_submission_id' => $submission->id,
            ]);

            return null;
        }
    }

    /**
     * @param array<string, mixed> $submissionData
     */
    private function logicPasses(FormIntegration $integration, array $submissionData): bool
    {
        $logic = $integration->logic;

        if (!$logic || empty((array) $logic)) {
            return true;
        }

        return FormLogicConditionChecker::conditionsMet(
            json_decode(json_encode($logic), true),
            $submissionData,
        );
    }
}
