<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Models\Email\EmailTemplate;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Email\Recovery\ManualRecoverySender;
use App\Service\Email\Recovery\RecoveryJourneyReader;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use LogicException;
use Throwable;

/**
 * Writing to one stuck customer, from the row where you noticed them.
 *
 * The console already lists every user and already knows which of them never
 * verified, never built anything, or built something nobody has answered. What
 * it could not do was act on that without leaving for a campaign tool and
 * hand-picking a recipient — which is how the wrong person gets the right
 * email.
 *
 * Every endpoint here answers about one named user, and every one of them is
 * allowed to say no. The dialog is only useful if it tells the truth before
 * anybody clicks: what stage this person is in, which message they would get
 * anyway, which templates cannot honestly be rendered for them, and exactly
 * what a manual send would replace.
 */
class UserEmailActionController extends Controller
{
    public function __construct(
        private readonly ManualRecoverySender $sender,
        private readonly RecoveryJourneyReader $journeys,
    ) {
        $this->middleware(['auth:api', 'admin']);
    }

    /**
     * Everything the send dialog needs, for this user, right now.
     */
    public function options(User $user): JsonResponse
    {
        return response()->json($this->sender->options($user));
    }

    /**
     * Render the chosen template against this recipient's real context.
     *
     * Sensitive action links are placeholders here. A preview is not a send,
     * and a verification link that has been through an admin's browser is no
     * longer only the recipient's.
     */
    public function preview(Request $request, User $user): JsonResponse
    {
        $data = $request->validate([
            'template_uuid' => 'required|uuid',
            'form_id' => 'nullable|integer',
            'locale' => 'nullable|string|max:10',
        ]);

        $template = $this->template($data['template_uuid']);
        $form = $this->form($user, $data['form_id'] ?? null);

        try {
            return response()->json(
                $this->sender->preview($user, $template, $form, $data['locale'] ?? null)
            );
        } catch (LogicException $exception) {
            // The context genuinely cannot be built — a verification preview
            // for somebody who verified while the dialog was open. Reported as
            // a validation problem so the dialog can re-read its options
            // instead of showing a rendering error nobody can act on.
            throw ValidationException::withMessages([
                'template_uuid' => $exception->getMessage(),
            ]);
        }
    }

    /**
     * One person's whole email story: milestones, decisions, and real sends.
     *
     * Read-only in the strictest sense — it uses the gate's preview rather than
     * its decide path, so opening somebody's journey never adds a row to it.
     */
    public function journey(Request $request, User $user): JsonResponse
    {
        $data = $request->validate([
            'limit' => 'nullable|integer|min:1|max:' . RecoveryJourneyReader::LIMIT,
        ]);

        return response()->json(
            $this->journeys->read($user, (int) ($data['limit'] ?? RecoveryJourneyReader::LIMIT))
        );
    }

    /**
     * Send it.
     *
     * `request_key` is required, not optional: this is the only thing standing
     * between a double-click and two emails. It is minted by the dialog when it
     * opens, so a retry of the same click reuses it and a second, deliberate
     * send does not.
     */
    public function send(Request $request, User $user): JsonResponse
    {
        $data = $request->validate([
            'template_uuid' => 'required|uuid',
            'request_key' => 'required|string|min:8|max:100',
            'form_id' => 'nullable|integer',
            'locale' => 'nullable|string|max:10',
            'expected_template_version' => 'nullable|integer|min:1',
        ]);

        $template = $this->template($data['template_uuid']);
        $form = $this->form($user, $data['form_id'] ?? null);

        // The content may have been edited between opening the dialog and
        // pressing send. The admin approved a specific version; sending a
        // different one is not what they agreed to.
        if (isset($data['expected_template_version'])
            && (int) $data['expected_template_version'] !== (int) $template->version) {
            throw ValidationException::withMessages([
                'expected_template_version' => 'התבנית עודכנה מאז שנפתח החלון. רעננו ובדקו את התצוגה המקדימה לפני השליחה.',
            ]);
        }

        try {
            $result = $this->sender->send(
                user: $user,
                template: $template,
                form: $form,
                actor: $request->user(),
                requestKey: $data['request_key'],
                locale: $data['locale'] ?? null,
            );
        } catch (Throwable $exception) {
            AdminAuditLogger::logFailure(
                'user.email.manual_send',
                targetType: $user,
                summary: 'Manual recovery email failed',
                meta: [
                    'template_key' => $template->key,
                    'error' => $exception->getMessage(),
                ],
            );

            throw $exception;
        }

        AdminAuditLogger::log(
            'user.email.manual_send',
            targetType: $user,
            summary: 'Manual recovery email: '.$result['outcome'],
            meta: [
                'template_key' => $template->key,
                'template_version' => $template->version,
                'form_id' => $form?->id,
                'outcome' => $result['outcome'],
                'reason' => $result['reason'],
                'purpose' => $result['purpose'],
                'ordinal' => $result['contact']['ordinal'] ?? null,
            ],
            // A refusal is a real answer, not a failure — but it is not a
            // success either, and an operator scanning the audit log for "did
            // this customer hear from us" needs to see the difference.
            status: in_array($result['outcome'], [
                ManualRecoverySender::OUTCOME_SENT,
                ManualRecoverySender::OUTCOME_DUPLICATE,
            ], true) ? \App\Models\AdminAuditLog::STATUS_SUCCESS : \App\Models\AdminAuditLog::STATUS_FAILURE,
        );

        return response()->json($result, match ($result['outcome']) {
            ManualRecoverySender::OUTCOME_REFUSED => 422,
            ManualRecoverySender::OUTCOME_IN_FLIGHT => 409,
            default => 200,
        });
    }

    /**
     * Stop, or restart, the automatic mail for this one person.
     *
     * Deliberately narrow: it silences proactive recovery, not transactional
     * mail and not an admin writing on purpose. Somebody who replied "please
     * stop emailing me" to a reminder should be paused here in one click,
     * without an unsubscribe that also costs them their receipts.
     */
    public function updateRecovery(Request $request, User $user): JsonResponse
    {
        $data = $request->validate([
            'paused' => 'required|boolean',
            'reason' => 'nullable|string|max:200',
        ]);

        $paused = (bool) $data['paused'];
        $user = $this->sender->setPaused($user, $paused, $request->user(), $data['reason'] ?? null);

        AdminAuditLogger::log(
            'user.email.recovery_pause',
            targetType: $user,
            summary: $paused ? 'Proactive recovery paused' : 'Proactive recovery resumed',
            meta: array_filter([
                'paused' => $paused,
                'reason' => $data['reason'] ?? null,
            ], fn ($value) => $value !== null),
        );

        return response()->json([
            'id' => $user->id,
            'recovery_paused' => $user->isRecoveryPaused(),
            'recovery_paused_at' => $user->email_recovery_paused_at?->toIso8601String(),
            'recovery_paused_reason' => $user->email_recovery_paused_reason,
        ]);
    }

    private function template(string $uuid): EmailTemplate
    {
        return EmailTemplate::query()->where('uuid', $uuid)->firstOrFail();
    }

    /**
     * Ownership is checked here rather than trusted from the client, because
     * the form id decides whose form title, link and answer count end up in
     * somebody else's inbox.
     */
    private function form(User $user, int|string|null $formId): ?Form
    {
        if ($formId === null) {
            return null;
        }

        $form = $user->forms()->whereKey($formId)->first();

        if ($form === null) {
            throw ValidationException::withMessages([
                'form_id' => 'הטופס אינו שייך למשתמש הזה.',
            ]);
        }

        return $form;
    }
}
