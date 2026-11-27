<?php

declare(strict_types=1);

namespace App\Services\Signing;

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\User;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\EntitlementWitness;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\WorkspaceInviteCap;
use InvalidArgumentException;
use LogicException;

final class SigningReminderInvitePermit
{
    private bool $claimed = false;
    private bool $consumed = false;
    private array $recipientIds = [];
    private ?int $refusedRecipientId = null;

    private function __construct(
        private readonly int $actorId,
        private readonly int $workspaceId,
        private readonly int $formId,
        private readonly int $submissionId,
        private readonly int $formRevision,
        private readonly int $submissionRevision,
        private readonly array $bindings,
        private readonly EntitlementWitness $witness,
    ) {
    }

    /** @param list<FormSubmissionParticipant> $participants */
    public static function reviewed(
        User $actor,
        Form $form,
        FormSubmission $submission,
        NativeEntitlementScope $scope,
        array $participants,
    ): self {
        self::assertScope($actor, $form, $scope);

        return new self(
            $actor->id,
            $form->workspace_id,
            $form->id,
            $submission->id,
            $form->definition_revision,
            $submission->submission_revision,
            self::bindings($participants),
            $scope->witness(),
        );
    }

    public function claim(): void
    {
        SubmissionFileStripes::assertEntry();
        if ($this->claimed) {
            throw new LogicException('Reminder invitation slots may only be claimed once.');
        }
        $this->claimed = true;
        $mail = SigningReminderMail::resolve();
        foreach ($this->bindings as $binding) {
            if ($mail->isAvailable()) {
                continue;
            }
            $channel = $binding['delivery_channel'] ?? FormSigningStep::CHANNEL_EMAIL;
            $phone = blank($binding['phone'] ?? null) ? null : PhoneNumber::parse($binding['phone']);
            $phoneAvailable = false;
            if (OutboundMessage::isChannel($channel) && $phone !== null && $phone->supportsChannel($channel)) {
                try {
                    $dispatcher = new MessageDispatcher(MessageDispatcher::resolveProvider($channel));
                    $phoneAvailable = $dispatcher->canDeliver($channel, $this->workspaceId);
                } catch (InvalidArgumentException) {
                    $phoneAvailable = false;
                }
            }
            abort_unless($phoneAvailable, 409, trans('messages.signing.reminder_failed'));
        }
        $cap = WorkspaceInviteCap::make();
        foreach ($this->bindings as $binding) {
            if (!$cap->attempt($this->workspaceId)) {
                $this->refusedRecipientId = $binding['id'];
                break;
            }
            $this->recipientIds[] = $binding['id'];
        }
    }

    /** @param list<FormSubmissionParticipant> $participants */
    public function consume(
        User $actor,
        Form $form,
        FormSubmission $submission,
        NativeEntitlementScope $scope,
        array $participants,
    ): array {
        self::assertScope($actor, $form, $scope);
        if (!$this->claimed || $this->consumed) {
            throw new LogicException('Reminder invitation slots are not available for this preparation.');
        }
        $this->consumed = true;
        $scope->assertWitness($this->witness);
        if ($actor->id !== $this->actorId || $form->workspace_id !== $this->workspaceId
            || $form->id !== $this->formId || $submission->id !== $this->submissionId
            || $form->definition_revision !== $this->formRevision
            || $submission->submission_revision !== $this->submissionRevision
            || self::bindings($participants) !== $this->bindings) {
            throw new EntitlementException(EntitlementFailure::HistoryChanged);
        }

        return $this->recipientIds;
    }

    public function refusedRecipientId(): ?int
    {
        return $this->refusedRecipientId;
    }

    /** @param list<FormSubmissionParticipant> $participants */
    public static function bindings(array $participants): array
    {
        return array_values(array_map(fn (FormSubmissionParticipant $participant) => $participant->only([
            'id', 'form_submission_id', 'form_signing_step_id', 'revision', 'routing_order',
            'action', 'email', 'name', 'phone', 'delivery_channel', 'locale',
        ]), $participants));
    }

    private static function assertScope(User $actor, Form $form, NativeEntitlementScope $scope): void
    {
        $active = app(NativeEntitlementRoots::class)->active(new EntitlementReadSet(
            EntitlementProfile::SubmissionQuota,
            [$form->workspace_id],
            [$form->id => $form->workspace_id],
        ));
        if ($active !== $scope) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $scope->assertUser($actor->id);
        $scope->assertQuotaWorkspaces($form->workspace_id, []);
    }

    public function __serialize(): array
    {
        throw new LogicException('A reminder invitation permit cannot leave its native request.');
    }
}
