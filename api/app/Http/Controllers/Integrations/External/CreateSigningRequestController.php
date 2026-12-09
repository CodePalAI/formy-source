<?php

namespace App\Http\Controllers\Integrations\External;

use App\Http\Requests\External\CreateSigningRequestRequest;
use App\Models\BulkSend;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\FormPrefillSanitizer;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Plans\PlanPolicy;
use App\Services\BulkSend\BulkSendService;
use App\Services\Signing\SigningFlowService;
use App\Services\Signing\SigningNotifier;
use App\Services\Messaging\WorkspaceInviteCap;
use Illuminate\Foundation\Auth\Access\AuthorizesRequests;
use Illuminate\Http\Exceptions\HttpResponseException;

/**
 * Sends one document, already filled in, to one person for signature.
 *
 * This is the single-recipient case of the bulk sender, exposed to automation
 * tools. The pattern it serves is the ordinary one for an agreement: a deal is
 * closed in a CRM, and the terms that were agreed — the package, the monthly
 * fee, the add-ons — have to appear on the contract the client opens, already
 * filled and not editable by them.
 *
 * Before this existed the only way to carry values in was a hand-built query
 * string, which puts every figure of a commercial agreement in a URL the
 * recipient can read and edit before signing.
 */
class CreateSigningRequestController
{
    use AuthorizesRequests;

    public function __invoke(CreateSigningRequestRequest $request, Form $form)
    {
        $this->authorize('update', $form);

        $submission = app(FormDefinitionOperations::class)->locked(
            $request->user(),
            $form,
            SubmissionRevision::formFromRequest($request),
            function (Form $form) use ($request) {
                \App\Services\Signing\SigningDocumentPolicy::assertSupported($form);
                if (app(\App\Services\Evidence\Admission\ProfileAdmission::class)->evaluate($form)?->profile === 'protected') {
                    $this->refuse('protected_entry_point_inactive', trans('evidence.errors.protected_entry_point_inactive'));
                }

                $blockers = $this->blockersFor($form);

                if ($blockers !== []) {
                    $this->refuse($blockers[0], trans('messages.bulk_send.blocked.' . $blockers[0]));
                }

                $cost = BulkSendService::make()->documentCostPerRecipient($form);

                if ($cost > 0) {
                    // Metered exactly as the same document sent from the UI. An
                    // unmetered API route is not a cheaper path to a signature, it is a
                    // way to stop counting them.
                    PlanPolicy::assertCanSubmitSigned($form->workspace, $cost);
                }

                $email = (string) $request->validated('email');
                $data = FormPrefillSanitizer::clean($form, (array) $request->validated('data', []));

                $submission = $form->submissions()->create([
                    'data' => $this->routedData($form, $data, $email),
                    'status' => FormSubmission::STATUS_COMPLETED,
                ]);

                $due = SigningFlowService::make()->initiate($submission, $form, $email);

                // `initiate()` returns nothing on every failure it has and logs
                // rather than throwing, so silence is indistinguishable from
                // success. Reporting a document as sent when it never left is the
                // one outcome an automation cannot recover from: the CRM records a
                // contract out for signature that nobody was ever asked to sign.
                if ($due === []) {
                    $this->refuse('routes_nowhere', trans('messages.bulk_send.routes_nowhere'));
                }

                // A "not now", not a "never": the allowance is per clock hour.
                // A 429 with the seconds left lets an automation retry by itself
                // (Zapier holds the step and runs it again) where the bare
                // exception used to surface as a 500 that read as Formy being down.
                if (WorkspaceInviteCap::make()->remaining($form->workspace_id) < count($due)) {
                    $resetsAt = now()->startOfHour()->addHour();

                    $this->refuse(
                        'invite_cap_reached',
                        trans('messages.bulk_send.invite_cap_reached'),
                        429,
                        ['Retry-After' => (string) max(1, (int) ceil(now()->diffInSeconds($resetsAt, true)))],
                    );
                }

                // `initiate()` creates the participants; it deliberately mints no
                // token and sends nothing. Without this the endpoint returns 201
                // for a document nobody was ever given a link to — and because a
                // pending participant still consumes signed-document quota while
                // matching neither reminder sweep (both require `invited_at` or
                // `token_expires_at`), the quota it burns is never released either.
                //
                // The count is compared rather than checked for non-zero: a chain
                // where one of two parallel approvers was told is not a chain that
                // was sent.
                if (SigningNotifier::make()->inviteGroup($due, $form) !== count($due)) {
                    throw new \RuntimeException(trans('messages.bulk_send.invite_not_delivered'));
                }

                return $submission;
            }
        );

        // The document now holds a unit of the account's signed allowance.
        \App\Jobs\Billing\CheckSignatureQuotaThresholds::queueFor((int) $form->workspace_id);

        return response()->json([
            'id' => $submission->id,
            'status' => $submission->fresh()->routing_status,
            'form_slug' => $form->slug,
            'email' => (string) $request->validated('email'),
            'data' => FormPrefillSanitizer::clean($form, (array) $request->validated('data', [])),
            ...SubmissionRevision::ownerMetadata($form, $submission),
        ], 201)->header('ETag', SubmissionRevision::ownerEtag($submission));
    }

    /**
     * Refuse the request with the message the API always gave and a stable
     * `code` an automation can act on.
     *
     * The API answers in Hebrew only, and an automation tool shows its users
     * its own language - Zapier requires English - so a refusal it cannot tell
     * apart from the others is a refusal it can only paste through untranslated.
     * The codes are the blocker keys BulkSendService already uses, plus the
     * three refusals of this endpoint. Thrown inside the locked transaction,
     * so nothing it started is kept.
     *
     * @param  array<string, string>  $headers
     */
    private function refuse(string $code, string $message, int $status = 422, array $headers = []): never
    {
        throw new HttpResponseException(response()->json([
            'message' => $message,
            'code' => $code,
        ], $status, $headers));
    }

    /**
     * The answers the document opens with, with routing applied last.
     *
     * Order is the security property. A step assigned `from_field` reads who to
     * ask from an answer, so a caller-supplied value for that same field would
     * redirect the signature to an address of their choosing. Routing therefore
     * overwrites the prefill rather than the other way round.
     *
     * The phone field is cleared rather than set, because this endpoint takes
     * no phone number. Leaving a caller's value there would hand the signing
     * link — a bearer credential — to whatever number they supplied on any step
     * that delivers over SMS or WhatsApp.
     *
     * @param  array<string,mixed>  $data
     * @return array<string,mixed>
     */
    private function routedData(Form $form, array $data, string $email): array
    {
        foreach ($form->signingSteps as $step) {
            if ($step->assignment_mode === FormSigningStep::ASSIGNMENT_FROM_FIELD
                && filled($step->assigned_field_id)) {
                $data[$step->assigned_field_id] = $email;
            }

            if (filled($step->assigned_phone_field_id)) {
                unset($data[$step->assigned_phone_field_id]);
            }
        }

        return $data;
    }

    /**
     * @return list<string>
     */
    private function blockersFor(Form $form): array
    {
        return BulkSendService::make()->blockersFor($form, BulkSend::MODE_SIGN, 1);
    }
}
