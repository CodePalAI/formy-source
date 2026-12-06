<?php

namespace App\Service\Integrations;

use App\Integrations\Handlers\EmailIntegration;
use App\Models\AdminAlert;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use App\Service\Admin\AdminAlertService;
use App\Service\AI\Prompts\Integration\CheckSpamEmailIntegrationPrompt;
use App\Service\Moderation\SpamReviewAlerts;
use Illuminate\Support\Facades\Log;

/**
 * Automated abuse detection for self-addressed email integrations — the shape
 * a credential-harvesting form takes.
 *
 * Like {@see \App\Service\Forms\FormSpamService}, this no longer blocks the
 * account it flags. The verdict becomes an alert on `/admin/alerts` and an
 * email to the operators; suspending the account remains a human decision.
 * A "needs review" verdict only does so while {@see SpamReviewAlerts} is on.
 */
class EmailIntegrationSpamService
{
    protected SpamReviewAlerts $reviewAlerts;

    public function __construct(
        protected AdminAlertService $adminAlertService,
        ?SpamReviewAlerts $reviewAlerts = null,
    ) {
        $this->reviewAlerts = $reviewAlerts ?? app(SpamReviewAlerts::class);
    }

    public function checkForSpam(Form $form, FormIntegration $integration): ?array
    {
        if (!$this->shouldCheck($form, $integration)) {
            return null;
        }

        if (!$this->hasOpenAiApiKey($form, $integration)) {
            return null;
        }

        try {
            $result = $this->analyze($form, $integration);

            if ($result['is_spam'] ?? false) {
                $this->raiseAlert(
                    $form,
                    $integration,
                    AdminAlert::SEVERITY_CRITICAL,
                    $result['reason'] ?? 'Automated email integration abuse detection',
                );
            } elseif ($result['needs_admin_review'] ?? false) {
                $reason = $result['reason'] ?? 'Email integration flagged for admin review';

                if ($this->reviewAlerts->enabled()) {
                    $this->raiseAlert($form, $integration, AdminAlert::SEVERITY_WARNING, $reason);
                } else {
                    Log::info('spam.review_alert_suppressed', [
                        'type' => AdminAlert::TYPE_SPAM_EMAIL_INTEGRATION,
                        'form_id' => $form->id,
                        'integration_id' => $integration->id,
                        'user_id' => $form->creator?->id,
                        'reason_length' => mb_strlen((string) $reason),
                        'reason_sha256' => hash('sha256', (string) $reason),
                    ]);
                }
            }

            return $result;
        } catch (\Throwable $e) {
            Log::error('Failed to check email integration for spam.', [
                'form_id' => $form->id,
                'integration_id' => $integration->id,
                'user_id' => $form->creator->id,
                'user_email' => $form->creator->email,
                'exception' => $e->getMessage(),
            ]);

            return null;
        }
    }

    protected function analyze(Form $form, FormIntegration $integration): array
    {
        return CheckSpamEmailIntegrationPrompt::run($form, $integration);
    }

    private function shouldCheck(Form $form, FormIntegration $integration): bool
    {
        // Skip if globally disabled
        if (!config('spam.enabled')) {
            return false;
        }

        // Get creator from form
        $creator = $form->creator;

        // Check if creator exists before accessing its properties
        if (!$creator) {
            return false;
        }

        if ($creator->is_blocked || $creator->admin || $creator->moderator) {
            return false;
        }

        // Skip if integration is not active
        if ($integration->status !== FormIntegration::STATUS_ACTIVE) {
            return false;
        }

        // Skip if send to is not the creator's email
        $data = (array) ($integration->data ?? (object) []);
        if (!$data || !isset($data['send_to'])) {
            return false;
        }

        // The recipient box is a contenteditable, so its stored value is markup:
        // a chip, or a `<div>` the browser wrapped around the address. Compare
        // what it resolves to, not how it happens to be written, or the check
        // silently stops running for everyone.
        $recipients = EmailIntegration::plainRecipientTokens((string) $data['send_to']);
        if ($recipients->count() !== 1 || $recipients->first() !== $creator->email) {
            return false;
        }

        // Skip if user account is too old (user is established)
        if ($creator->created_at->diffInMonths(now()) > 3) {
            return false;
        }

        // Skip checking users who were manually unblocked by admin in the past 7 days
        // This saves AI costs and prevents immediate re-blocking of reviewed users
        if ($this->wasRecentlyManuallyUnblocked($creator, 7)) {
            return false;
        }

        // Check integration content for obvious spam keywords first (cost optimization)
        if ($this->containsKeywords($integration)) {
            return true;
        }

        // Check risky users (unsubscribed + new)
        if ($this->isRiskyUser($creator)) {
            return true;
        }

        // Random check for other users
        return (rand(1, 100) <= config('spam.random_check_percentage', 0));
    }

    private function hasOpenAiApiKey(Form $form, FormIntegration $integration): bool
    {
        if (!blank(config('services.openai.api_key'))) {
            return true;
        }

        Log::warning('Skipping email integration spam check because OpenAI API key is not configured.', [
            'form_id' => $form->id,
            'integration_id' => $integration->id,
            'user_id' => $form->creator?->id,
        ]);

        return false;
    }

    private function isRiskyUser(User $user): bool
    {
        // Free user registered in the last N days
        // A no-card trial is not a payment; see FormSpamService::isRiskyUser().
        return (!$user->is_subscribed || $user->isOnPlanTrial())
            && $user->created_at->diffInDays(now()) <= config('spam.risky_user_days', 7);
    }

    private function containsKeywords(FormIntegration $integration): bool
    {
        $data = (array) ($integration->data ?? (object) []);
        $content = strtolower(
            json_encode($data) . ' ' .
                ($data['subject'] ?? '') . ' ' .
                ($data['email_content'] ?? '')
        );

        $keywords = config('spam.keywords', []);

        foreach ($keywords as $keyword) {
            if (str_contains($content, strtolower($keyword))) {
                return true;
            }
        }

        return false;
    }

    private function wasRecentlyManuallyUnblocked(User $user, int $days = 7): bool
    {
        $history = $user->meta['blocking_history'] ?? [];
        if (empty($history)) {
            return false;
        }

        $recentDate = now()->subDays($days);

        foreach (array_reverse($history) as $block) {
            // Check if this block was manually unblocked
            if (
                !is_null($block['unblocked_by']) &&
                !is_null($block['unblocked_at']) &&
                \Carbon\Carbon::parse($block['unblocked_at'])->isAfter($recentDate)
            ) {
                return true;
            }
        }

        return false;
    }

    /**
     * Hand the verdict to the moderation queue. Keyed on the integration rather
     * than the form: one form can carry several, and they are judged apart.
     */
    private function raiseAlert(
        Form $form,
        FormIntegration $integration,
        string $severity,
        string $reason,
    ): void {
        $this->adminAlertService->raise(
            type: AdminAlert::TYPE_SPAM_EMAIL_INTEGRATION,
            title: $form->title ?: 'Untitled form',
            user: $form->creator,
            reason: $reason,
            severity: $severity,
            target: $integration,
            meta: [
                'form_id' => $form->id,
                'form_slug' => $form->slug,
                'form_url' => front_url('/forms/' . $form->slug),
                'integration_id' => $integration->id,
                'user_registered_days_ago' => $form->creator?->created_at?->diffInDays(now()),
                'is_subscribed' => $form->creator?->is_subscribed,
                'total_forms' => $form->creator?->forms()->count(),
            ],
        );
    }
}
