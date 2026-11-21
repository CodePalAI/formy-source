<?php

declare(strict_types=1);

namespace App\Services\Signing;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Forms\SigningReminderPublication;
use App\Models\User;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Forms\FormRevision;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use Illuminate\Support\Facades\Gate;

final class SigningReminderAuthority
{
    /** @return array{actor: User, form: Form, submission: FormSubmission, participant: FormSubmissionParticipant} */
    public static function locked(SigningReminderPublication $publication, NativeEntitlementScope $scope): array
    {
        $active = app(NativeEntitlementRoots::class)->active(self::readSet($publication));
        if ($active !== $scope) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $scope->assertQuotaWorkspaces($publication->workspace_id, []);
        $actor = app(UserAuthorizationLock::class)->acquire($publication->actor_id);
        if ($actor->is_blocked || $actor->security_revision !== $publication->actor_security_revision) {
            throw new SigningReminderRevoked('actor_changed');
        }
        $form = Form::whereKey($publication->form_id)
            ->where('workspace_id', $publication->workspace_id)->first();
        if ($form === null) {
            throw new SigningReminderRevoked('target_missing');
        }
        $form->setRelation('workspace', $scope->workspace($publication->workspace_id));
        Gate::forUser($actor)->authorize('update', $form);
        FormRevision::check($form, $publication->form_revision);
        $scope->assertWitness($publication->witness());
        $submission = $form->submissions()->whereKey($publication->submission_id)->lockForUpdate()->first();
        if ($submission === null) {
            throw new SigningReminderRevoked('target_missing');
        }
        $submission->setRelation('form', $form);
        Gate::forUser($actor)->authorize('update', $submission);
        // Other participants may decide without invalidating this still-current invitation.
        if ($submission->revision !== $publication->signing_revision
            || $submission->routing_status !== FormSubmission::ROUTING_IN_PROGRESS
            || $submission->current_routing_order !== $publication->routing_order) {
            throw new SigningReminderRevoked('target_changed');
        }
        $participant = $submission->participants()->whereKey($publication->participant_id)
            ->lockForUpdate()->first();
        if ($participant === null || $participant->decision !== null
            || !in_array($participant->status, [
                FormSubmissionParticipant::STATUS_NOTIFIED,
                FormSubmissionParticipant::STATUS_VIEWED,
            ], true)
            || !hash_equals($publication->recipient_binding, SigningReminderSnapshot::participantBinding($participant))) {
            throw new SigningReminderRevoked('recipient_changed');
        }
        if ($publication->expires_at->lte(now()) || $participant->token_expires_at?->lte(now()) !== false) {
            throw new SigningReminderRevoked('expired');
        }

        return compact('actor', 'form', 'submission', 'participant');
    }

    public static function readSet(SigningReminderPublication $publication): EntitlementReadSet
    {
        return new EntitlementReadSet(
            EntitlementProfile::SubmissionQuota,
            [$publication->workspace_id],
            [$publication->form_id => $publication->workspace_id],
        );
    }
}
