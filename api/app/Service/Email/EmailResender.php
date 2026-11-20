<?php

namespace App\Service\Email;

use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use Illuminate\Support\Facades\Log;

/**
 * Sends an email again, on purpose.
 *
 * The ledger records every email but offered no way to act on one, which meant
 * the answer to "the customer never got their invoice" was to ask them to
 * trigger it again — if there was a way to trigger it at all. Half of the
 * dunning and onboarding mail has no user-reachable button.
 *
 * A resend is a **new** message, not a revival of the old row. The original
 * keeps its own delivery history, the copy gets its own, and the link between
 * them survives in metadata so the ledger can show both. Nothing about the
 * original is mutated except a counter.
 *
 * Everything that guards a normal send guards this one: suppression, consent,
 * the deliverability breaker. A resend that bypassed them would be the single
 * easiest way to mail somebody who has unsubscribed.
 */
class EmailResender
{
    /** The row names a template that no longer exists, or never did. */
    public const REASON_NO_TEMPLATE = 'no_template';

    /** The template exists but is a draft or archived. */
    public const REASON_TEMPLATE_INACTIVE = 'template_inactive';

    /**
     * The row predates templates, or came from a Laravel Mailable.
     *
     * There is no stored body to re-send and no template to re-render, so the
     * honest answer is that this one cannot be repeated from here.
     */
    public const REASON_NOT_TEMPLATED = 'not_templated';

    /** The address is suppressed, or the recipient opted out of the category. */
    public const REASON_BLOCKED = 'blocked';

    /** Already resent as many times as the configuration allows. */
    public const REASON_LIMIT = 'limit_reached';

    /** Nothing to repeat: the original never reached a transport. */
    public const REASON_NEVER_SENT = 'never_sent';

    /** The rebuilt context cannot supply what the template asks for. */
    public const REASON_CONTEXT_LOST = 'context_lost';

    public function __construct(
        private readonly TemplateMailer $mailer,
        private readonly EmailContextBuilder $context,
        private readonly LiquidRenderer $liquid,
        private readonly ContactPolicy $policy,
    ) {
    }

    /**
     * Why this message cannot be resent, or null if it can.
     *
     * Split out from {@see resend()} so the panel can disable the button with
     * an explanation rather than offering an action that fails on click.
     */
    public function blockReason(EmailMessage $message): ?string
    {
        if (! is_string($message->template_key) || $message->template_key === '') {
            return self::REASON_NOT_TEMPLATED;
        }

        $template = $this->template($message);

        if ($template === null) {
            return self::REASON_NO_TEMPLATE;
        }

        if ($template->status !== EmailTemplate::STATUS_ACTIVE) {
            return self::REASON_TEMPLATE_INACTIVE;
        }

        // Shadow rows were rendered and deliberately not sent; cancelled ones
        // were called off. Neither is a delivery failure, and "resend" is the
        // wrong verb for both — sending them now would put out mail somebody
        // decided should not go.
        if (in_array($message->status, [EmailMessage::STATUS_SHADOW, EmailMessage::STATUS_CANCELLED], true)) {
            return self::REASON_NEVER_SENT;
        }

        if ($this->resendCount($message) >= $this->limit()) {
            return self::REASON_LIMIT;
        }

        if (! $this->mailer->allows((string) $message->to_email, $template->category, $message->user)) {
            return self::REASON_BLOCKED;
        }

        if ($this->missingVariables($template, $this->contextFor($message)) !== []) {
            return self::REASON_CONTEXT_LOST;
        }

        return null;
    }

    /**
     * @return array{ok: bool, reason: ?string, missing?: array<int, string>}
     */
    public function resend(EmailMessage $message, ?User $actor = null): array
    {
        $reason = $this->blockReason($message);

        if ($reason !== null) {
            return [
                'ok' => false,
                'reason' => $reason,
                'missing' => $reason === self::REASON_CONTEXT_LOST
                    ? $this->missingVariables($this->template($message), $this->contextFor($message))
                    : [],
            ];
        }

        $template = $this->template($message);
        $root = $this->root($message);

        $sent = $this->mailer->send(
            template: $template,
            email: (string) $message->to_email,
            data: $this->contextFor($message),
            user: $message->user,
            locale: $message->locale,
            resendOf: (string) $root->uuid,
            // The copy is the same kind of email the original was, so the
            // ledger keeps telling the truth about what we send people.
            initiation: $message->initiation,
            // ...but an administrator clicking "resend" is a human decision,
            // not us taking initiative, so it carries an authorisation rather
            // than spending a slot. A resend refused because the original
            // already spent today's budget would be the feature failing at the
            // exact moment somebody reached for it.
            policyCheck: $this->policy->authorise($message->user),
        );

        if (! $sent) {
            // The mailer refused after our pre-check passed: the breaker
            // tripped, or consent changed between the two calls.
            return ['ok' => false, 'reason' => self::REASON_BLOCKED];
        }

        $metadata = $root->metadata ?? [];
        $metadata['resend_count'] = $this->resendCount($root) + 1;
        $metadata['last_resent_at'] = now()->toIso8601String();
        $metadata['last_resent_by'] = $actor?->id;
        $root->forceFill(['metadata' => $metadata])->save();

        Log::info('Email resent by an administrator', [
            'original' => $root->uuid,
            'actor' => $actor?->id,
            'template' => $template->key,
        ]);

        return ['ok' => true, 'reason' => null];
    }

    /**
     * How many times this message has already been repeated.
     *
     * Counted on the root, so chaining resends of resends cannot walk past the
     * limit one hop at a time.
     */
    public function resendCount(EmailMessage $message): int
    {
        return (int) ($this->root($message)->metadata['resend_count'] ?? 0);
    }

    public function limit(): int
    {
        return max(0, (int) config('email.resend.max_per_message', 3));
    }

    /**
     * The message a resend chain started from.
     *
     * A copy carries the original's uuid in its metadata. Following it means
     * the counter, and the limit, belong to one conversation rather than to
     * whichever row the operator happened to click.
     */
    public function root(EmailMessage $message): EmailMessage
    {
        $originUuid = $message->metadata['resend_of'] ?? null;

        if (! is_string($originUuid) || $originUuid === '') {
            return $message;
        }

        return EmailMessage::query()->where('uuid', $originUuid)->first() ?? $message;
    }

    private function template(EmailMessage $message): ?EmailTemplate
    {
        if (! is_string($message->template_key) || $message->template_key === '') {
            return null;
        }

        return EmailTemplate::query()->where('key', $message->template_key)->first();
    }

    /**
     * The variables to render with.
     *
     * An automation run stored the exact context its email was built from, and
     * using it means the copy says what the original said. Without one the
     * context is rebuilt from the recipient, which is enough for anything whose
     * template only speaks about the user and not enough for anything else —
     * which is what {@see missingVariables()} is for.
     */
    private function contextFor(EmailMessage $message): array
    {
        if ($message->email_automation_run_id !== null) {
            $run = EmailAutomationRun::query()->find($message->email_automation_run_id);

            if ($run !== null && is_array($run->context) && $run->context !== []) {
                return $run->context;
            }
        }

        $stored = $message->metadata['context'] ?? null;

        if (is_array($stored) && $stored !== []) {
            return $stored;
        }

        return $this->context->forUser($message->user);
    }

    /**
     * Variables the template asks for that the context cannot answer.
     *
     * Rendering with a hole produces an email that says "your invoice for is
     * overdue", which is worse than not resending at all.
     *
     * @return array<int, string>
     */
    private function missingVariables(?EmailTemplate $template, array $context): array
    {
        if ($template === null) {
            return [];
        }

        // Scanned across every locale's content, since the subject and the
        // blocks all live in the same JSON column and a resend can land on any
        // of them depending on the recipient's language.
        $referenced = collect($this->liquid->referencedVariables(
            json_encode($template->content, JSON_UNESCAPED_UNICODE) ?: ''
        ))->unique();

        return $referenced
            ->reject(fn (string $path) => $this->resolvable($path, $context))
            ->values()
            ->all();
    }

    /**
     * Is a dotted variable path present in the context?
     *
     * Globals are excluded: the mailer adds them at send time, after this runs,
     * so treating them as missing would block every resend.
     */
    private function resolvable(string $path, array $context): bool
    {
        $root = explode('.', $path)[0];

        if (in_array($root, TemplateMailer::GLOBAL_VARIABLE_ROOTS, true)) {
            return true;
        }

        return data_get($context, $path) !== null;
    }
}
