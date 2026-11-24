<?php

namespace App\Service\Email\Recovery;

use App\Models\Email\EmailRecoveryContact;
use App\Models\Email\EmailTemplate;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Email\EmailConsentService;
use App\Service\Email\EmailContextBuilder;
use App\Service\Email\EmailDeliverabilityGuard;
use App\Service\Email\EmailTemplateRenderer;
use App\Service\Email\EmailTriggerRegistry;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * The admin's own send, coordinated with the automatic ones.
 *
 * An admin looking at a stuck customer knows something the scheduler does not,
 * and the whole point of this feature is to let them act on it. What they must
 * not be able to do is act *twice* — theirs plus the machine's — or write an
 * email whose merge tags describe somebody else.
 *
 * So a manual send is not a separate sending product. It claims the same slot
 * the scheduler would have claimed, out of the same per-person budget, and a
 * successful one therefore *replaces* the next automatic message rather than
 * adding to it. That is the entire coordination mechanism; there is no second
 * ledger and no second set of limits to keep in step.
 *
 * The corollary is deliberate: when there is no slot to claim — the person is
 * unstuck, or the budget is spent — the send is refused with the reason rather
 * than quietly sent outside the system. An email nobody is accounting for is
 * how a customer ends up hearing the same thing three times.
 */
class ManualRecoverySender
{
    /**
     * A slot was claimed and the transport took the message.
     */
    public const OUTCOME_SENT = 'sent';

    /**
     * Handed over, no confirmation. Somebody has to look; see the journey.
     */
    public const OUTCOME_UNCERTAIN = 'uncertain';

    /**
     * Definitely not sent, and the slot went back.
     */
    public const OUTCOME_REFUSED = 'refused';

    /**
     * The same request arrived twice. The answer is the first one's.
     */
    public const OUTCOME_DUPLICATE = 'duplicate';

    /**
     * Everything is fine but somebody else is mid-send on this slot.
     */
    public const OUTCOME_IN_FLIGHT = 'in_flight';

    /**
     * A template the recipient's situation cannot answer honestly.
     *
     * Not a permission problem — a factual one. A subscription email needs a
     * subscription, a verification link needs an unverified address, and there
     * is no honest way to render either without them.
     */
    public const BLOCK_TEMPLATE = RecoveryDecision::REASON_TEMPLATE_UNAVAILABLE;

    public const BLOCK_CONTEXT = RecoveryDecision::REASON_CONTEXT_MISSING;

    public const BLOCK_FORM = RecoveryDecision::REASON_FORM_UNAVAILABLE;

    public const BLOCK_CONSENT = RecoveryDecision::REASON_CONSENT_BLOCKED;

    public const BLOCK_ACCOUNT = RecoveryDecision::REASON_ACCOUNT_INELIGIBLE;

    public const BLOCK_ALLOWANCE = RecoveryDecision::REASON_ALLOWANCE_EXHAUSTED;

    public const BLOCK_STAGE_COMPLETE = RecoveryDecision::REASON_STAGE_COMPLETE;

    public const BLOCK_DELIVERABILITY = RecoveryDecision::REASON_DELIVERABILITY_PAUSED;

    /**
     * Not a block. The admin is sending a message for a stage the person is no
     * longer in — sometimes exactly right, so it is shown and allowed.
     */
    public const WARN_STAGE_MISMATCH = RecoveryDecision::REASON_STAGE_ADVANCED;

    public const WARN_RECOVERY_PAUSED = RecoveryDecision::REASON_USER_PAUSED;

    /**
     * Stand-in for a link only a real send is allowed to mint.
     */
    private const PREVIEW_URL_PLACEHOLDER = 'https://formy.co.il/…';

    public function __construct(
        private readonly RecoveryPolicy $policy,
        private readonly RecoveryStateResolver $resolver,
        private readonly RecoveryContactCoordinator $contacts,
        private readonly RecoveryJourneyRecorder $recorder,
        private readonly RecoveryGate $gate,
        private readonly EmailContextBuilder $context,
        private readonly EmailTemplateRenderer $renderer,
        private readonly EmailConsentService $consent,
        private readonly EmailDeliverabilityGuard $deliverability,
    ) {
    }

    /**
     * Everything the send dialog needs to be honest before anyone clicks.
     */
    public function options(User $user): array
    {
        $state = $this->resolver->resolve($user);
        $purpose = $state->purpose();
        $ordinal = $purpose ? $this->contacts->nextOrdinal($user, $purpose) : null;
        $recommended = $purpose && $ordinal
            ? $this->policy->templateFor($purpose, $state->stage, $ordinal)
            : null;

        $templates = $this->candidates($user, $state, $purpose, $recommended);

        return [
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'email_verified_at' => $user->email_verified_at?->toIso8601String(),
                'created_at' => $user->created_at?->toIso8601String(),
                'last_seen_at' => $this->resolver->lastSeenAt($user)?->toIso8601String(),
                'recovery_paused' => $user->isRecoveryPaused(),
                'recovery_paused_at' => $user->email_recovery_paused_at?->toIso8601String(),
                'recovery_paused_reason' => $user->email_recovery_paused_reason,
            ],
            'state' => $state->toArray(),
            'policy' => [
                'enabled' => $this->policy->enabled(),
                'owned' => $this->policy->owns($user->created_at),
                'in_cohort' => $this->policy->withinCohort($user->created_at),
                'in_window' => $this->policy->withinOnboardingWindow($user->created_at),
                'manual_hold_hours' => $this->policy->manualHoldHours(),
            ],
            'slot' => $this->slot($user, $state, $purpose, $ordinal),
            'schedule' => $this->schedule($user, $purpose),
            'forms' => $this->forms($user),
            'templates' => $templates,
            'recommended_template_key' => $recommended,
        ];
    }

    /**
     * Render one template against this recipient, without sending or minting.
     */
    public function preview(User $user, EmailTemplate $template, ?Form $form = null, ?string $locale = null): array
    {
        $data = $this->contextFor($user, $template, $form, mint: false);
        $unsubscribeUrl = $this->consent->unsubscribeUrlFor($user->email, $template->category);
        $rendered = $this->renderer->render(
            $template,
            array_replace_recursive($data, [
                'unsubscribe_url' => $unsubscribeUrl,
            ]),
            $locale,
        );

        return [
            'subject' => $rendered['subject'],
            'html' => $rendered['html'],
            'locale' => $rendered['locale'],
            'to' => $user->email,
            'reply_to' => $template->reply_to,
            'category' => $template->category,
            'blockers' => $this->blockersFor($user, $template, $form),
        ];
    }

    /**
     * Claim the slot and hand the message over.
     *
     * @param  string  $requestKey  Makes a retry or a double-click safe.
     */
    public function send(
        User $user,
        EmailTemplate $template,
        ?Form $form,
        User $actor,
        string $requestKey,
        ?string $locale = null,
    ): array {
        $state = $this->resolver->resolve($user);
        $purpose = $state->purpose();

        if ($purpose === null) {
            return $this->refusal(self::BLOCK_STAGE_COMPLETE, $state);
        }

        if ($blockers = $this->blockersFor($user, $template, $form)) {
            return $this->refusal($blockers[0], $state);
        }

        // Built before the slot is claimed. A template whose merge tags this
        // person cannot answer must not burn a message from their budget, and
        // this is the last place that can tell.
        $data = $this->contextFor($user, $template, $form, mint: true);

        $contact = $this->contacts->reserve(
            user: $user,
            purpose: $purpose,
            channel: EmailRecoveryContact::CHANNEL_MANUAL,
            stage: $state->stage,
            actor: $actor,
            requestKey: $requestKey,
            templateKey: $template->key,
            context: array_filter([
                'form_id' => $form?->id,
                'template_version' => $template->version,
            ]),
        );

        if ($contact === null) {
            // Either the budget is spent or a send already holds the slot.
            // They read very differently to the person deciding what to do
            // next — one says wait, the other says there is nothing left —
            // so they are answered differently.
            return $this->contacts->inFlightCount($user, $purpose) > 0
                ? $this->refusal(RecoveryDecision::REASON_ALREADY_IN_FLIGHT, $state, self::OUTCOME_IN_FLIGHT)
                : $this->refusal(self::BLOCK_ALLOWANCE, $state);
        }

        // reserve() answers an already-seen request key with its original row.
        // Anything already resolved is that first send, not a new one.
        if ($contact->isResolved()) {
            return $this->result(self::OUTCOME_DUPLICATE, $state, $contact);
        }

        $outcome = $this->contacts->deliver($contact, $template, $user, $data, $locale);

        $this->recorder->recordManual(
            user: $user,
            decisionType: $outcome->isRefused() ? RecoveryDecision::SKIP : RecoveryDecision::SEND,
            reason: $outcome->isRefused() ? ($outcome->reason ?? 'refused') : null,
            actor: $actor,
            purpose: $purpose,
            stage: $state->stage,
            message: $outcome->message,
            ordinal: $contact->ordinal,
            context: array_filter([
                'template_key' => $template->key,
                'template_version' => $template->version,
                'form_id' => $form?->id,
            ]),
        );

        return $this->result(
            match (true) {
                $outcome->isRefused() => self::OUTCOME_REFUSED,
                $outcome->isUncertain() => self::OUTCOME_UNCERTAIN,
                default => self::OUTCOME_SENT,
            },
            $state,
            $contact->refresh(),
            $outcome->reason,
        );
    }

    /**
     * Turn this person's proactive recovery on or off.
     *
     * Manual sends are untouched by it: the switch is about mail nobody asked
     * for, and an admin writing deliberately is not that.
     */
    public function setPaused(User $user, bool $paused, ?User $actor, ?string $reason = null): User
    {
        DB::transaction(function () use ($user, $paused, $actor, $reason) {
            $user->forceFill([
                'email_recovery_paused_at' => $paused ? now() : null,
                'email_recovery_paused_by' => $paused ? $actor?->id : null,
                'email_recovery_paused_reason' => $paused ? $reason : null,
            ])->save();
        });

        $this->recorder->recordManual(
            user: $user,
            decisionType: $paused ? RecoveryDecision::EXIT : RecoveryDecision::SEND,
            reason: $paused ? RecoveryDecision::REASON_USER_PAUSED : null,
            actor: $actor,
            context: array_filter([
                'action' => $paused ? 'recovery_paused' : 'recovery_resumed',
                'note' => $reason,
            ]),
        );

        return $user->refresh();
    }

    /**
     * Why this template cannot be sent to this person right now.
     *
     * Ordered so the first entry is the one worth showing: the fact that makes
     * the email impossible comes before the fact that makes it undeliverable.
     *
     * @return array<int, string>
     */
    public function blockersFor(User $user, EmailTemplate $template, ?Form $form = null): array
    {
        $blockers = [];

        if (! $template->isActive() || $template->trashed()) {
            $blockers[] = self::BLOCK_TEMPLATE;
        }

        $subject = EmailTriggerRegistry::subjectFor($template->trigger_key);

        if ($subject === 'subscription') {
            // There is no way to fill in an amount or a renewal date that is
            // both truthful and available here, and a plausible-looking wrong
            // number in a billing email is worse than no email.
            $blockers[] = self::BLOCK_CONTEXT;
        }

        if ($subject === 'form') {
            if ($form === null || (string) $form->creator_id !== (string) $user->id) {
                $blockers[] = self::BLOCK_FORM;
            }
        }

        if ($template->trigger_key === 'user.email_unverified' && $user->hasVerifiedEmail()) {
            $blockers[] = self::BLOCK_CONTEXT;
        }

        if (! $this->resolver->isContactable($user)) {
            $blockers[] = self::BLOCK_ACCOUNT;
        }

        if (! $this->consent->allows($user->email, $template->category, $user)) {
            $blockers[] = self::BLOCK_CONSENT;
        }

        if (! $this->deliverability->allows($template->category)) {
            $blockers[] = self::BLOCK_DELIVERABILITY;
        }

        return array_values(array_unique($blockers));
    }

    /**
     * @return array<int, string>
     */
    private function warningsFor(User $user, EmailTemplate $template, RecoveryState $state): array
    {
        $warnings = [];
        $purpose = $state->purpose();

        if ($purpose !== null && ! in_array($template->key, $this->policy->templatesFor($purpose), true)) {
            $warnings[] = self::WARN_STAGE_MISMATCH;
        }

        if ($user->isRecoveryPaused()) {
            $warnings[] = self::WARN_RECOVERY_PAUSED;
        }

        return $warnings;
    }

    /**
     * The templates worth offering, recovery's own first.
     */
    private function candidates(User $user, RecoveryState $state, ?RecoveryPurpose $purpose, ?string $recommended): array
    {
        $keys = $purpose ? $this->policy->templatesFor($purpose) : [];

        $templates = EmailTemplate::query()
            ->where('status', EmailTemplate::STATUS_ACTIVE)
            ->orderBy('name')
            ->get();

        $form = $state->form ?? $user->forms()->latest('id')->first();

        return $templates
            ->map(function (EmailTemplate $template) use ($user, $state, $keys, $recommended, $form) {
                $subject = EmailTriggerRegistry::subjectFor($template->trigger_key);

                return [
                    'key' => $template->key,
                    'uuid' => $template->uuid,
                    'name' => $template->name,
                    'subject' => $template->subject,
                    'category' => $template->category,
                    'trigger_key' => $template->trigger_key,
                    'version' => $template->version,
                    'requires_form' => $subject === 'form',
                    'group' => in_array($template->key, $keys, true) ? 'recovery' : 'other',
                    'recommended' => $template->key === $recommended,
                    'blockers' => $this->blockersFor($user, $template, $subject === 'form' ? $form : null),
                    'warnings' => $this->warningsFor($user, $template, $state),
                ];
            })
            ->sortBy([
                fn ($a, $b) => ($b['recommended'] <=> $a['recommended']),
                fn ($a, $b) => ($a['group'] <=> $b['group']),
                fn ($a, $b) => (count($a['blockers']) <=> count($b['blockers'])),
            ])
            ->values()
            ->all();
    }

    /**
     * Which automatic message this send would take the place of.
     */
    private function slot(User $user, RecoveryState $state, ?RecoveryPurpose $purpose, ?int $ordinal): array
    {
        $allowance = $purpose ? $this->policy->allowanceFor($purpose) : 0;

        return [
            'purpose' => $purpose?->value,
            'purpose_label' => $purpose?->label(),
            'stage' => $state->stage->value,
            'stage_label' => $state->stage->label(),
            'ordinal' => $ordinal,
            'allowance' => $allowance,
            'remaining' => $purpose ? $this->contacts->remainingAllowance($user, $purpose) : 0,
            // Null is a real answer and the dialog says so rather than
            // promising a replacement that will not happen.
            'replaces_automatic' => $purpose !== null && $ordinal !== null,
            'holds_until' => $purpose !== null && $ordinal !== null
                ? now()->addHours($this->policy->manualHoldHours())->toIso8601String()
                : null,
        ];
    }

    /**
     * What the scheduler would do next, asked without writing it down.
     */
    private function schedule(User $user, ?RecoveryPurpose $purpose): array
    {
        $decision = $purpose ? $this->gate->preview($user, $purpose) : null;
        $last = $this->contacts->historyFor($user)->first();

        return [
            'decision' => $decision?->decision,
            'reason' => $decision?->reason,
            'next_eligible_at' => $decision?->nextEligibleAt?->toIso8601String(),
            'last_contact_at' => $last?->resolved_at?->toIso8601String() ?? $last?->reserved_at?->toIso8601String(),
            'last_contact_channel' => $last?->channel,
            'last_contact_template_key' => $last?->template_key,
            'last_manual_contact_at' => $this->contacts->lastManualContactAt($user)?->toIso8601String(),
        ];
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function forms(User $user): array
    {
        return $user->forms()
            ->withCount(['submissions' => fn ($query) => $query
                ->where('form_submissions.status', FormSubmission::STATUS_COMPLETED)])
            ->latest('id')
            ->limit(50)
            ->get()
            ->map(fn (Form $form) => [
                'id' => $form->id,
                'title' => $form->title,
                'slug' => $form->slug,
                'visibility' => $form->visibility,
                'is_draft' => $form->visibility !== 'public' || $form->is_closed,
                'submissions_count' => (int) ($form->submissions_count ?? 0),
                'created_at' => $form->created_at?->toIso8601String(),
            ])
            ->all();
    }

    /**
     * Real context for a real recipient.
     *
     * `$mint` is the whole reason this is one method: a preview must never mint
     * a verification link, because a preview is not a send and a link handed to
     * an admin's browser is a link that has left the recipient's control.
     */
    private function contextFor(User $user, EmailTemplate $template, ?Form $form, bool $mint): array
    {
        $data = $form !== null
            ? $this->context->build($form)
            : $this->context->build($user);

        if ($template->trigger_key === 'user.email_unverified') {
            $data = $mint
                ? array_replace_recursive($data, $this->context->forVerificationSend($user))
                : array_replace_recursive($data, ['verification_url' => self::PREVIEW_URL_PLACEHOLDER]);
        }

        return $data;
    }

    private function refusal(string $reason, RecoveryState $state, string $outcome = self::OUTCOME_REFUSED): array
    {
        return [
            'outcome' => $outcome,
            'reason' => $reason,
            'stage' => $state->stage->value,
            'purpose' => $state->purpose()?->value,
            'contact' => null,
            'message' => null,
        ];
    }

    private function result(string $outcome, RecoveryState $state, EmailRecoveryContact $contact, ?string $reason = null): array
    {
        $message = $contact->message;

        return [
            'outcome' => $outcome,
            'reason' => $reason,
            'stage' => $state->stage->value,
            'purpose' => $contact->purpose,
            'contact' => [
                'id' => $contact->id,
                'ordinal' => $contact->ordinal,
                'status' => $contact->status,
                'template_key' => $contact->template_key,
                'reserved_at' => $contact->reserved_at?->toIso8601String(),
                'resolved_at' => $contact->resolved_at?->toIso8601String(),
            ],
            'message' => $message ? [
                'uuid' => $message->uuid,
                'status' => $message->status,
                'subject' => $message->subject,
                'sent_at' => $message->sent_at?->toIso8601String(),
            ] : null,
            'holds_until' => $outcome === self::OUTCOME_SENT
                ? Carbon::instance($contact->resolved_at ?? now())
                    ->addHours($this->policy->manualHoldHours())->toIso8601String()
                : null,
        ];
    }
}
