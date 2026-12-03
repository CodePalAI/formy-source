<?php

namespace App\Service\Forms;

use App\Models\AdminAlert;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Admin\AdminAlertService;
use App\Service\AI\Prompts\Form\CheckSpamFormPrompt;
use App\Service\Moderation\SpamReviewAlerts;
use Carbon\Carbon;
use Illuminate\Support\Facades\Log;

/**
 * Automated abuse detection for form content.
 *
 * This service does not block anyone, and deliberately so. It used to: a
 * positive verdict from the prompt suspended the account, drafted every form
 * the user owned and mailed them a suspension notice, all without a human ever
 * seeing the evidence — so a false positive read to the customer as "Formy
 * broke my account overnight". Every verdict now becomes a row on the
 * `/admin/alerts` queue plus an email to the operators, and blocking stays a
 * deliberate admin action taken from the console.
 *
 * A "needs review" verdict only becomes an alert while an admin has switched
 * on {@see SpamReviewAlerts}; abuse verdicts always do.
 */
class FormSpamService
{
    protected FormSpamContentAnalyzer $contentAnalyzer;

    protected SpamReviewAlerts $reviewAlerts;

    public function __construct(
        protected AdminAlertService $adminAlertService,
        ?FormSpamContentAnalyzer $contentAnalyzer = null,
        ?SpamReviewAlerts $reviewAlerts = null,
    ) {
        $this->contentAnalyzer = $contentAnalyzer ?? new FormSpamContentAnalyzer();
        $this->reviewAlerts = $reviewAlerts ?? app(SpamReviewAlerts::class);
    }

    public function checkForm(Form $form): void
    {
        if (! config('spam.enabled') || ! $this->shouldCheck($form)) {
            return;
        }

        if (! $this->hasOpenAiApiKey($form)) {
            return;
        }

        try {
            $result = $this->analyze($form);

            if ($result['is_spam']) {
                $this->raiseAlert(
                    $form,
                    AdminAlert::SEVERITY_CRITICAL,
                    $result['reason'] ?? 'Automated form abuse detection',
                );
            } elseif ($result['needs_admin_review'] ?? false) {
                $reason = $result['reason'] ?? 'Form flagged for admin review';

                if ($this->reviewAlerts->enabled()) {
                    $this->raiseAlert($form, AdminAlert::SEVERITY_WARNING, $reason);
                } else {
                    Log::info('spam.review_alert_suppressed', [
                        'type' => AdminAlert::TYPE_SPAM_FORM,
                        'form_id' => $form->id,
                        'user_id' => $form->creator?->id,
                        'reason_length' => mb_strlen((string) $reason),
                        'reason_sha256' => hash('sha256', (string) $reason),
                    ]);
                }
            }
        } catch (\Throwable $e) {
            Log::error('Failed to check form for spam.', [
                'form_id' => $form->id,
                'exception' => $e->getMessage(),
            ]);
        }
    }

    protected function analyze(Form $form): array
    {
        return CheckSpamFormPrompt::run($form);
    }

    private function shouldCheck(Form $form): bool
    {
        // Check if creator exists before accessing its properties
        if (! $form->creator) {
            return false;
        }

        if ($form->creator->is_blocked || $form->creator->admin || $form->creator->moderator) {
            return false;
        }

        if ($form->creator->created_at->diffInMonths(now()) > 3) {
            return false;
        }

        // Skip checking users who were manually unblocked by admin in the past 7 days
        // This saves AI costs and prevents immediate re-blocking of reviewed users
        if ($this->wasRecentlyManuallyUnblocked($form->creator, 7)) {
            return false;
        }

        if ($this->containsKeywords($form)) {
            return true;
        }

        if ($this->isRiskyUser($form->creator)) {
            return true;
        }

        // Random check for other users
        return rand(1, 100) <= config('spam.random_check_percentage', 0);
    }

    private function hasOpenAiApiKey(Form $form): bool
    {
        if (! blank(config('services.openai.api_key'))) {
            return true;
        }

        Log::warning('Skipping form spam check because OpenAI API key is not configured.', [
            'form_id' => $form->id,
            'user_id' => $form->creator?->id,
        ]);

        return false;
    }

    private function isRiskyUser(User $user): bool
    {
        // Example: Free user registered in the last N days
        // A no-card trial is not a payment: it must not buy a new account out
        // of full screening.
        return (! $user->is_subscribed || $user->isOnPlanTrial())
            && $user->created_at->diffInDays(now()) <= config('spam.risky_user_days', 7);
    }

    private function containsKeywords(Form $form): bool
    {
        $content = strtolower($this->contentAnalyzer->keywordScanText($form));
        $keywords = config('spam.keywords', []);

        foreach ($keywords as $keyword) {
            if (str_contains($content, strtolower($keyword))) {
                return true;
            }
        }

        return false;
    }

    /**
     * Check if user was manually unblocked by admin within the specified days
     */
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
                ! is_null($block['unblocked_by']) &&
                ! is_null($block['unblocked_at']) &&
                Carbon::parse($block['unblocked_at'])->isAfter($recentDate)
            ) {
                return true;
            }
        }

        return false;
    }

    /**
     * Hand the verdict to the moderation queue.
     *
     * The reason is copied verbatim from the detector — an operator judging a
     * possible false positive needs the model's own words, not a paraphrase.
     */
    private function raiseAlert(Form $form, string $severity, string $reason): void
    {
        $this->adminAlertService->raise(
            type: AdminAlert::TYPE_SPAM_FORM,
            title: $form->title ?: 'Untitled form',
            user: $form->creator,
            reason: $reason,
            severity: $severity,
            target: $form,
            meta: [
                'form_id' => $form->id,
                'form_slug' => $form->slug,
                'form_url' => front_url('/forms/'.$form->slug),
                'user_registered_days_ago' => $form->creator?->created_at?->diffInDays(now()),
                'is_subscribed' => $form->creator?->is_subscribed,
                'total_forms' => $form->creator?->forms()->count(),
            ],
        );
    }
}
