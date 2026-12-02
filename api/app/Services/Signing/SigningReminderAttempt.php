<?php

declare(strict_types=1);

namespace App\Services\Signing;

use App\Mail\Forms\SigningInvitationMail;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Forms\SigningReminderPublication;
use App\Models\Messaging\MessagingDelivery;
use App\Service\Email\EmailMessageRecorder;
use App\Service\Email\TemplateSendOutcome;
use App\Service\Enterprise\EnterpriseMessagingQuota;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\DeliveryLedger;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\MessageResult;
use App\Services\Messaging\MetaTemplateFactory;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use LogicException;
use PDO;
use RuntimeException;
use Symfony\Component\Mime\Email;
use Throwable;

final class SigningReminderAttempt
{
    private bool $admissionStarted = false;
    private bool $released = false;
    private bool $consumed = false;
    private ?Connection $connection = null;
    private ?PDO $pdo = null;
    private ?Form $form = null;
    private ?FormSubmissionParticipant $participant = null;
    private ?EmailMessage $email = null;
    private ?MessagingDelivery $delivery = null;
    private ?MessageDispatcher $dispatcher = null;
    private ?OutboundMessage $phone = null;
    private ?MessageResult $refusal = null;
    private ?string $providerBinding = null;
    private ?string $subject = null;
    private ?SigningReminderMail $mail = null;

    private function __construct(
        private SigningReminderPublication $publication,
        private readonly string $claimToken,
        private readonly SigningReminderSnapshot $snapshot,
        private readonly string $renderer,
    ) {
    }

    public static function prepare(SigningReminderPublication $publication, string $claimToken): self
    {
        SubmissionFileStripes::assertEntry();
        if ($publication->state !== SigningReminderPublication::CLAIMED
            || $publication->claim_token !== $claimToken || $publication->envelope === null) {
            throw new SigningReminderRevoked('claim_lost');
        }
        $renderer = SigningReminderSnapshot::rendererFingerprint();
        if (!hash_equals($publication->renderer_fingerprint, $renderer)) {
            throw new SigningReminderRevoked('renderer_changed');
        }
        $snapshot = SigningReminderSnapshot::fromArray($publication->envelope);
        $attempt = new self($publication, $claimToken, $snapshot, $renderer);
        if ($publication->channel === FormSigningStep::CHANNEL_EMAIL) {
            $attempt->mail = SigningReminderMail::resolve();
            $attempt->subject = $snapshot->subject();
        } else {
            $attempt->preparePhone();
        }

        return $attempt;
    }

    private function preparePhone(): void
    {
        $this->dispatcher = new MessageDispatcher(MessageDispatcher::resolveProvider($this->publication->channel));
        $provider = $this->dispatcher->providerName($this->publication->channel);
        $this->providerBinding = $this->dispatcher->signingReminderProviderBinding($this->publication->channel);
        if (blank($this->snapshot->value('phone'))) {
            $this->refusal = MessageResult::failed($provider, 'missing_phone', 'The reminder recipient has no phone number.');
            return;
        }
        $phone = PhoneNumber::parse($this->snapshot->value('phone'));
        if ($phone === null) {
            $this->refusal = MessageResult::failed($provider, 'invalid_phone', 'The reminder recipient phone number is invalid.');
            return;
        }
        $variables = $this->snapshot->templateVariables();
        $this->phone = new OutboundMessage(
            to: $phone,
            channel: $this->publication->channel,
            body: $this->snapshot->body(),
            templateVariables: $variables,
            context: [
                'submission_id' => $this->publication->submission_id,
                'participant_id' => $this->publication->participant_id,
            ],
            metaTemplate: $this->publication->channel === OutboundMessage::CHANNEL_WHATSAPP
                ? MetaTemplateFactory::invitation($variables, $this->snapshot->value('locale'))
                : null,
            purpose: OutboundMessage::PURPOSE_INVITATION,
            expiresAt: $this->snapshot->expiresAt(),
        );
        $this->refusal = $this->dispatcher->inspectSigningReminder($this->phone, $this->publication->workspace_id);
    }

    public function admit(): bool
    {
        SubmissionFileStripes::assertEntry();
        if ($this->admissionStarted) {
            throw new LogicException('A reminder attempt may enter admission only once.');
        }
        $this->admissionStarted = true;
        $admitted = app(NativeEntitlementRoots::class)->run(
            SigningReminderAuthority::readSet($this->publication),
            [$this->publication->actor_id],
            fn (NativeEntitlementScope $scope) => $this->admitUnderRoots($scope),
        );
        // afterCommit cannot mint this permission: run() must have returned.
        $this->released = $admitted;

        return $admitted;
    }

    private function admitUnderRoots(NativeEntitlementScope $scope): bool
    {
        $context = SigningReminderAuthority::locked(
            SigningReminderPublication::whereKey($this->publication->id)->firstOrFail(),
            $scope,
        );
        $current = SigningReminderPublication::whereKey($this->publication->id)->lockForUpdate()->firstOrFail();
        if ($current->state !== SigningReminderPublication::CLAIMED
            || $current->claim_token !== $this->claimToken || $current->claim_expires_at?->lte(now()) !== false) {
            throw new SigningReminderRevoked('claim_lost');
        }
        if (!hash_equals($current->renderer_fingerprint, $this->renderer)
            || $current->envelope !== $this->snapshot->toArray()) {
            throw new SigningReminderRevoked('renderer_changed');
        }
        $this->publication = $current;
        $this->form = $context['form'];
        $this->participant = $context['participant'];
        if ($current->channel === FormSigningStep::CHANNEL_EMAIL) {
            if ($this->mail === null) {
                throw new LogicException('The reminder mail transport was not inspected.');
            }
            $this->mail->assertCurrentConfiguration();
            if (!$this->mail->isAvailable()) {
                $current->forceFill([
                    'state' => SigningReminderPublication::REFUSED,
                    'outcome' => [
                        'channel' => FormSigningStep::CHANNEL_EMAIL,
                        'status' => SigningReminderPublication::REFUSED,
                        'reason' => $this->mail->unavailableReason,
                    ],
                    'envelope' => null,
                    'completed_at' => now(),
                ])->save();

                return false;
            }
            $this->email = EmailMessage::create([
                'dedupe_key' => 'signing-reminder:'.$current->uuid,
                'template_key' => 'system.signing-invitation',
                'mailable_class' => SigningInvitationMail::class,
                'source_type' => SigningReminderPublication::class,
                'source_id' => $current->id,
                'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
                'initiation' => EmailMessage::INITIATION_REQUESTED,
                'status' => EmailMessage::STATUS_QUEUED,
                'to_email' => $this->snapshot->value('email'),
                'to_name' => $this->snapshot->value('name'),
                'subject' => $this->subject,
                'locale' => $this->snapshot->value('locale'),
                'mailer' => $this->mail->name,
                'provider' => $this->mail->provider,
            ]);
            if (!$this->email->exists || $this->email->id === null) {
                throw new RuntimeException('Reminder email ledger save was cancelled.');
            }
            $current->email_message_id = $this->email->id;
            $current->provider = $this->email->provider;
        } else {
            $this->assertProviderBinding();
            $refusal = $this->refusal;
            if ($refusal === null) {
                $refusal = $this->dispatcher->lockSigningReminderConsent($this->phone, $current, $scope);
            }
            if ($refusal !== null) {
                return $this->refusePhone($refusal);
            }
            $receipt = PlanPolicy::reserveMessagingCreditWithReceipt($scope->workspace($current->workspace_id), [
                'channel' => $this->phone->channel,
                'purpose' => $this->phone->purpose,
                'segments' => $this->phone->channel === OutboundMessage::CHANNEL_SMS
                    ? EnterpriseMessagingQuota::segments($this->phone->body)
                    : null,
            ]);
            $current->credit_receipt = $receipt->toArray();
            if (!$receipt->allowed) {
                return $this->refusePhone(MessageResult::failed(
                    $this->dispatcher->providerName($current->channel),
                    'quota_exceeded',
                    'Monthly messaging allowance exhausted for this workspace.',
                ));
            }
            $current->provider = $this->dispatcher->providerName($current->channel);
            $current->provider_binding = $this->providerBinding;
            if ($this->dispatcher->usesManagedSigningReminder($current->channel)) {
                $this->delivery = app(DeliveryLedger::class)->begin($this->phone, $current->provider, $current->workspace_id);
                if (!$this->delivery->exists || $this->delivery->id === null || blank($this->delivery->uuid)) {
                    throw new RuntimeException('Reminder messaging ledger save was cancelled.');
                }
                $current->messaging_delivery_uuid = $this->delivery->uuid;
                $this->phone = $this->phone->withCorrelationId($this->delivery->uuid);
            }
        }
        $current->state = SigningReminderPublication::ATTEMPT_STARTED;
        $current->attempt_started_at = now();
        $current->save();
        $this->connection = DB::connection();
        $this->pdo = $this->connection->getPdo();

        return true;
    }

    private function refusePhone(MessageResult $result): bool
    {
        $this->publication->forceFill([
            'state' => SigningReminderPublication::REFUSED,
            'outcome' => $this->phoneAudit($result),
            'envelope' => null,
            'completed_at' => now(),
        ])->save();
        $this->mergePhoneAudit($this->publication->outcome);

        return false;
    }

    private function mergePhoneAudit(array $audit): void
    {
        if ($this->participant === null) {
            throw new LogicException('Reminder recipient was not locked.');
        }
        if (!$this->participant->forceFill([
            'meta' => array_merge((array) $this->participant->meta, ['delivery' => $audit]),
        ])->save()) {
            throw new RuntimeException('Reminder delivery audit save was cancelled.');
        }
    }

    private function consume(): void
    {
        SubmissionFileStripes::assertEntry();
        if (!$this->released || $this->consumed || $this->connection !== DB::connection()
            || $this->pdo !== DB::connection()->getPdo()) {
            throw new LogicException('Reminder transport requires its released one-shot admission.');
        }
        $current = SigningReminderPublication::whereKey($this->publication->id)->firstOrFail();
        if ($current->state !== SigningReminderPublication::ATTEMPT_STARTED
            || $current->claim_token !== $this->claimToken
            || $current->attempt_started_at === null) {
            throw new SigningReminderRevoked('claim_lost');
        }
        $this->consumed = true;
    }

    public function phoneForTransport(): OutboundMessage
    {
        if ($this->phone === null || $this->publication->channel === FormSigningStep::CHANNEL_EMAIL) {
            throw new LogicException('The reminder has no prepared phone message.');
        }
        $this->consume();
        $this->assertProviderBinding();

        return $this->phone;
    }

    public function assertDiagnosticMessage(OutboundMessage $message): void
    {
        if (!$this->released || !$this->consumed || $message !== $this->phone) {
            throw new LogicException('Reminder diagnostics require the admitted transport message.');
        }
    }

    public function sendEmail(): TemplateSendOutcome
    {
        if ($this->email === null || $this->form === null || $this->participant === null || $this->mail === null
            || $this->publication->channel !== FormSigningStep::CHANNEL_EMAIL) {
            throw new LogicException('The reminder has no admitted email.');
        }
        $this->consume();
        if (!hash_equals($this->renderer, SigningReminderSnapshot::rendererFingerprint())) {
            return TemplateSendOutcome::refused('renderer_changed', $this->email);
        }
        $uuid = $this->email->uuid;
        $mail = (new SigningInvitationMail(
            participant: $this->participant,
            form: $this->form,
            signingUrl: $this->snapshot->value('signing_url'),
            ownerName: $this->snapshot->value('owner_name'),
            ownerEmail: $this->snapshot->value('owner_email'),
        ))->withReminderSnapshot($this->snapshot)
            ->withSymfonyMessage(function (Email $message) use ($uuid): void {
                $message->getHeaders()->addTextHeader(config('email.headers.message_id', 'X-Formy-Message-Id'), $uuid);
            });
        try {
            $sent = $this->mail->mailer()->to($this->snapshot->value('email'))->sendNow($mail);
        } catch (Throwable) {
            return self::emailEvidence($this->email, 'mail_transport_unknown');
        }
        if ($sent === null) {
            return self::emailEvidence($this->email, 'mail_transport_unconfirmed');
        }
        try {
            $current = $this->email->fresh();
            if ($current === null) {
                throw new RuntimeException('Reminder email acceptance ledger is missing.');
            }
            if ($current->sent_at === null) {
                if (!$current->forceFill(['provider_message_id' => $sent->getMessageId()])->save()) {
                    throw new RuntimeException('Reminder email acceptance receipt save was cancelled.');
                }
                app(EmailMessageRecorder::class)->record($current, EmailMessageEvent::SENT, 'sent:'.$current->uuid);
                if ($current->fresh()?->sent_at === null) {
                    throw new RuntimeException('Reminder email acceptance receipt is missing.');
                }
            }
        } catch (Throwable) {
            SigningReminderPublisher::report($this->publication->uuid, 'accepted_email_receipt_missing');
        }

        return TemplateSendOutcome::accepted($this->email);
    }

    public static function emailEvidence(?EmailMessage $message, string $unknownReason): TemplateSendOutcome
    {
        $current = $message?->fresh();
        if ($current === null) {
            return TemplateSendOutcome::uncertain($unknownReason, $message);
        }
        if ($current->sent_at !== null || in_array($current->status, [
            EmailMessage::STATUS_SENT, EmailMessage::STATUS_DELIVERED,
            EmailMessage::STATUS_BOUNCED, EmailMessage::STATUS_COMPLAINED,
        ], true)) {
            return TemplateSendOutcome::accepted($current);
        }

        return match ($current->status) {
            EmailMessage::STATUS_SUPPRESSED => TemplateSendOutcome::refused('consent_blocked', $current),
            EmailMessage::STATUS_CANCELLED => TemplateSendOutcome::refused('cancelled', $current),
            default => TemplateSendOutcome::uncertain($unknownReason, $current),
        };
    }

    public function assertProviderBinding(): void
    {
        if ($this->dispatcher === null || $this->providerBinding === null
            || !hash_equals(
                $this->providerBinding,
                $this->dispatcher->signingReminderProviderBinding($this->publication->channel),
            )) {
            throw new SigningReminderRevoked('renderer_changed');
        }
    }

    public function phoneAudit(MessageResult $result): array
    {
        return [
            ...$result->toAudit(),
            'channel' => $this->publication->channel,
            ...($this->phone === null ? [] : ['to' => $this->phone->to->masked()]),
            'fell_back_to_email' => !$result->accepted,
        ];
    }

    public function publication(): SigningReminderPublication
    {
        return $this->publication;
    }

    public function dispatcher(): MessageDispatcher
    {
        return $this->dispatcher ?? throw new LogicException('The reminder has no phone dispatcher.');
    }

    public function delivery(): ?MessagingDelivery
    {
        return $this->delivery;
    }

    public function __serialize(): array
    {
        throw new LogicException('A reminder attempt cannot leave its native process and transaction lifetime.');
    }
}
