<?php

namespace App\Observers\Audit;

use App\Models\Forms\FormSubmission;
use App\Service\Audit\AuditLogger;
use App\Service\Privacy\FormPrivacyPolicy;

/**
 * Submissions, recorded as events and never as content.
 *
 * `data` is the respondent's answers — names, phone numbers, ID numbers,
 * whatever the form asked for — and it is already stored, once, on the
 * submission itself. Copying it into an audit row would duplicate personal
 * data into a table with a different access model and a different retention
 * policy, so this records that a submission happened, to which form, and
 * nothing about what it said.
 *
 * Keeping the answers out was never enough on its own, though. `created` and
 * `completed` both fire inside the *respondent's* request, so the request
 * context the audit logger attaches by default — IP, device, user agent,
 * session — described the person filling in the form. That bypassed the
 * owner's `enable_ip_tracking` setting and the protected preset alike, and
 * made the documented promise that IP is collected only on request false for
 * every form. `withoutRespondentIdentity()` below is what restores it.
 *
 * Nor do these two events name the respondent's account. A respondent signed
 * in to Formy sends their dashboard token with the answer, and the logger used
 * to record that account as the actor. The job that stores a respondent's
 * answer now runs inside {@see \App\Service\Audit\RespondentRequest}, so the
 * actor is a guest whatever the form's IP setting. An owner's own writes, such
 * as a bulk send, are not respondent requests and keep their actor.
 *
 * `deleted` is deliberately not treated the same way. That event is raised by
 * whoever removed the submission — an owner in the dashboard, or the retention
 * job — so the request context describes the actor, which is exactly what an
 * audit trail is for.
 */
class FormSubmissionAuditObserver
{
    public function created(FormSubmission $submission): void
    {
        AuditLogger::recordAfterCommit('submission.created', [
            'target' => $submission,
            'workspace_id' => $submission->form?->workspace_id,
            'without_respondent_identity' => self::withoutRespondentIdentity($submission),
            'summary' => 'Form submission received.',
            'meta' => array_filter([
                'form_id' => $submission->form_id,
                'form_title' => $submission->form?->title,
                'form_slug' => $submission->form?->slug,
                'status' => $submission->status,
                'is_signed' => $submission->is_signed ?: null,
                'completion_time' => $submission->completion_time,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function deleted(FormSubmission $submission): void
    {
        AuditLogger::recordAfterCommit('submission.deleted', [
            'target' => $submission,
            'workspace_id' => $submission->form?->workspace_id,
            'summary' => 'Form submission deleted.',
            'meta' => array_filter([
                'form_id' => $submission->form_id,
                'form_slug' => $submission->form?->slug,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function updated(FormSubmission $submission): void
    {
        if (!$submission->wasChanged('status') || $submission->status !== FormSubmission::STATUS_COMPLETED) {
            return;
        }

        AuditLogger::recordAfterCommit('submission.completed', [
            'target' => $submission,
            'workspace_id' => $submission->form?->workspace_id,
            'without_respondent_identity' => self::withoutRespondentIdentity($submission),
            'summary' => 'Partial form submission completed.',
            'meta' => [
                'form_id' => $submission->form_id,
                'status' => $submission->status,
            ],
        ]);
    }

    /**
     * True when this submission's form may not retain the respondent's IP.
     *
     * Delegates to the policy rather than re-reading `enable_ip_tracking`, so
     * the audit trail and the submission row cannot drift apart on the one
     * question they must always answer identically.
     */
    private static function withoutRespondentIdentity(FormSubmission $submission): bool
    {
        return !FormPrivacyPolicy::storesRespondentIp($submission->form);
    }
}
