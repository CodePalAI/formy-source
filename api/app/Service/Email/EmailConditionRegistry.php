<?php

namespace App\Service\Email;

use App\Integrations\Handlers\EmailIntegration;
use App\Models\Billing\Subscription;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailJourneyEvent;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\User;
use App\Service\Email\Recovery\RecoveryDecision;

/**
 * The checks a step may run immediately before it acts.
 *
 * Named and code-backed rather than an expression language, for the same reason
 * triggers are: a condition is a promise about live state, and only code can
 * keep it. An admin picks "the form still has no responses" from a list; they
 * do not write `form.submissions_count == 0` against a context that was frozen
 * three days ago and has been wrong for two of them.
 *
 * This re-checking is the single biggest functional gain over Make.com. There,
 * a scheduled email is a decision made at enrolment; here it is a decision made
 * at delivery.
 */
class EmailConditionRegistry
{
    /**
     * @return array<string, array{label: string, description: string}>
     */
    public static function all(): array
    {
        return [
            'form.still_has_no_responses' => [
                'label' => 'לטופס עדיין אין תשובות',
                'description' => 'נבדק מול מסד הנתונים ברגע השליחה, לא ברגע ההרשמה לרצף.',
            ],
            'form.still_never_shared' => [
                'label' => 'הטופס עדיין ציבורי ואף אחד לא פתח אותו',
                'description' => 'עוצר את תזכורת השיתוף אם הטופס כבר נצפה, קיבל תשובה, הוסתר או שסביבת העבודה שלו נמחקה.',
            ],
            'form.still_exists' => [
                'label' => 'הטופס עדיין קיים',
                'description' => 'טופס שנמחק לא אמור להפיק תזכורות.',
            ],
            'user.email_still_unverified' => [
                'label' => 'המשתמש עדיין לא אימת דוא״ל',
                'description' => 'עוצר תזכורת אימות למי שאימת בינתיים.',
            ],
            'user.still_has_no_forms' => [
                'label' => 'המשתמש עדיין לא יצר טופס',
                'description' => 'עוצר תזכורת "בוא ניצור טופס" למי שכבר יצר.',
            ],
            'user.still_active' => [
                'label' => 'החשבון עדיין פעיל',
                'description' => 'לא שולחים למשתמש שנחסם או שמחק את חשבונו.',
            ],
            'subscription.still_past_due' => [
                'label' => 'המנוי עדיין בפיגור תשלום',
                'description' => 'עוצר רצף גבייה למי ששילם בינתיים.',
            ],
            'form.owner_not_already_notified' => [
                'label' => 'הבעלים לא קיבל כבר את התשובה במייל',
                'description' => 'עוצר את "התשובה הראשונה התקבלה" כשהתראת המייל של הטופס כבר שלחה לבעלים את התשובה עצמה.',
            ],
            'form.first_response_still_news' => [
                'label' => 'התשובה הראשונה עדיין חדשה',
                'description' => 'אם ההודעה נדחתה (למשל בגלל שבת) ובינתיים הגיעו לטופס תשובות נוספות, היא כבר לא חדשה ולא נשלחת.',
            ],
        ];
    }

    /**
     * Why a failed condition stopped a journey, in the journal's vocabulary.
     *
     * The admin journey view explains a stop through a reason code. A step
     * that only said "condition 1" left an operator to open the automation
     * and guess which check it was.
     */
    public static function reasonFor(string $condition): string
    {
        return match ($condition) {
            'form.owner_not_already_notified' => RecoveryDecision::REASON_ALREADY_NOTIFIED,
            'form.first_response_still_news' => RecoveryDecision::REASON_SUPERSEDED_BY_RESPONSES,
            'form.still_exists' => RecoveryDecision::REASON_FORM_DELETED,
            'user.still_active' => RecoveryDecision::REASON_ACCOUNT_INELIGIBLE,
            'form.still_has_no_responses',
            'form.still_never_shared',
            'user.email_still_unverified',
            'user.still_has_no_forms',
            'subscription.still_past_due' => RecoveryDecision::REASON_STAGE_ADVANCED,
            default => RecoveryDecision::REASON_CONDITION_FAILED,
        };
    }

    public static function keys(): array
    {
        return array_keys(self::all());
    }

    public static function exists(?string $key): bool
    {
        return $key !== null && array_key_exists($key, self::all());
    }

    /**
     * Do every one of a step's conditions still hold?
     *
     * All must pass. An unknown condition fails closed — a step whose check
     * cannot be evaluated must not send, because the check was written down
     * precisely to stop some sends.
     */
    public function passes(array $conditions, EmailAutomationRun $run): bool
    {
        return $this->firstFailing($conditions, $run) === null;
    }

    /**
     * The first condition that no longer holds, or null when they all do.
     *
     * Same order and the same fail-closed rule as {@see passes()}; this one
     * also says which check stopped the step, so the stop can be explained.
     */
    public function firstFailing(array $conditions, EmailAutomationRun $run): ?string
    {
        foreach ($conditions as $condition) {
            if (! $this->evaluate((string) $condition, $run)) {
                return (string) $condition;
            }
        }

        return null;
    }

    public function evaluate(string $condition, EmailAutomationRun $run): bool
    {
        $subject = $run->subject;
        $user = $run->user;

        return match ($condition) {
            'form.still_has_no_responses' => $subject instanceof Form
                && $subject->submissions()->count() === 0,

            'form.still_never_shared' => $subject instanceof Form
                && $subject->visibility === 'public'
                && ! $subject->is_closed
                && $subject->workspace()->exists()
                && ! $subject->views()->exists()
                && ! $subject->statistics()->exists()
                && ! $subject->submissions()->exists(),

            'form.still_exists' => $subject instanceof Form,

            'user.email_still_unverified' => $user instanceof User
                && $user->email_verified_at === null,

            'user.still_has_no_forms' => $user instanceof User
                && ! $user->forms()->authored()->exists(),

            'user.still_active' => $user instanceof User
                && $user->blocked_at === null,

            'subscription.still_past_due' => $this->subscriptionOf($run)?->status === 'past_due',

            'form.owner_not_already_notified' => $subject instanceof Form
                && ! $this->ownerAlreadyNotified($subject, $run),

            'form.first_response_still_news' => $subject instanceof Form
                && ! $this->supersededWhileHeld($subject, $run),

            default => false,
        };
    }

    /**
     * Did the form's own email notification already put a response in the
     * recipient's inbox?
     *
     * The first-response email exists to tell somebody their form works. When
     * the form already emails them every response, the notification for that
     * very response arrived first and said more, and a second email saying
     * "your first response arrived" is noise.
     *
     * Read from the integration's own record: an active email notification
     * addressed to the person this email would go to, with a successful run
     * since the first completed response. Integration events do not carry a
     * submission id, so "since the first response" is the closest honest
     * reading of "for that response".
     */
    private function ownerAlreadyNotified(Form $form, EmailAutomationRun $run): bool
    {
        $recipient = mb_strtolower(trim((string) ($run->email ?? $run->user?->email)));

        if ($recipient === '') {
            return false;
        }

        $firstResponseAt = $form->submissions()
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->min('created_at');

        if ($firstResponseAt === null) {
            return false;
        }

        return FormIntegration::query()
            ->where('form_id', $form->id)
            ->where('integration_id', 'email')
            ->where('status', FormIntegration::STATUS_ACTIVE)
            ->whereHas('events', fn ($query) => $query
                ->where('status', FormIntegrationsEvent::STATUS_SUCCESS)
                ->where('created_at', '>=', $firstResponseAt))
            ->get(['id', 'data'])
            ->contains(fn (FormIntegration $integration) => EmailIntegration::plainRecipientTokens(
                (string) ($integration->data?->send_to ?? ''),
            )->contains(fn (string $address) => mb_strtolower($address) === $recipient));
    }

    /**
     * Was this message held, and did the form move on while it waited?
     *
     * Sent straight away, "your first response arrived" is news even if a
     * second response lands in the same minute. Held over Shabbat, it arrives
     * after the form has ten, and congratulates the owner on something they
     * stopped thinking about a day ago.
     */
    private function supersededWhileHeld(Form $form, EmailAutomationRun $run): bool
    {
        $held = EmailJourneyEvent::query()
            ->where('automation_run_id', $run->id)
            ->where('decision', RecoveryDecision::DEFER)
            ->exists();

        if (! $held) {
            return false;
        }

        $atEnrolment = (int) data_get($run->context, 'form.submissions_count', 1);

        return $form->submissions()
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->count() > max(1, $atEnrolment);
    }

    /**
     * The run's subscription, whether the run is scoped to one directly or to
     * the user who owns it.
     */
    private function subscriptionOf(EmailAutomationRun $run): ?Subscription
    {
        if ($run->subject instanceof Subscription) {
            return $run->subject;
        }

        $user = $run->user;

        if (! $user instanceof User) {
            return null;
        }

        return Subscription::query()
            ->where('billable_id', $user->id)
            ->where('billable_type', $user->getMorphClass())
            ->latest('id')
            ->first();
    }
}
