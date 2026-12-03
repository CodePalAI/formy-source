<?php

namespace App\Http\Controllers\Morning;

use App\Http\Controllers\Controller;
use App\Http\Resources\Morning\MorningConnectionResource;
use App\Mail\MorningSetupRequestMail;
use App\Models\Forms\Form;
use App\Models\Morning\MorningConnection;
use App\Models\Workspace;
use App\Service\Auth\EmailVerificationGate;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningAvailability;
use App\Service\Morning\MorningConnectionVerifier;
use App\Service\Morning\MorningTelemetry;
use App\Service\Morning\Partner\MorningConnectionDisconnector;
use App\Service\Morning\Partner\MorningConnectionForms;
use App\Service\Morning\Partner\MorningEmailOwnershipException;
use App\Service\Morning\Partner\MorningSamplePreview;
use App\Service\Morning\Partner\MorningPartnerRequestOutcome;
use App\Service\Morning\Partner\MorningPartnerCallbackResult;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Workspace-level Morning (חשבונית ירוקה) connection management.
 *
 * Connections are created only by approval (MorningPartnerController and the
 * signed callback); there is no way to paste a key. What is left here is
 * reading, renaming, re-checking, moving forms between connections, a sample
 * preview, and disconnecting.
 *
 * Every action that exercises credentials runs three gates in the same
 * order: availability (kill switch, allowlist, plan), workspace membership,
 * then the admin-only connection policy. Availability comes first
 * deliberately — a workspace without the feature should not be able to probe
 * which connection ids exist.
 */
class MorningConnectionController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    public function index(Workspace $workspace): JsonResponse
    {
        $this->guardStoredWorkspace($workspace);

        // Listing is admin-only for the same reason reading one is. The
        // resource carries the business Morning verified — including its tax
        // id — and the fingerprint of the live key, and a form editor who is
        // not an admin has no business seeing either.
        $this->assertAdmin($workspace);

        $connections = $workspace->morningConnections()->with('partnerAttempt')->orderByDesc('id')->get();
        $forms = app(MorningConnectionForms::class);
        $formCounts = $forms->countsFor($workspace);
        $allFormCounts = $forms->countsFor($workspace, includeTrashed: true);
        $connections->each(function (MorningConnection $connection) use ($formCounts, $allFormCounts) {
            $live = $formCounts[$connection->id] ?? 0;
            $connection->setAttribute('forms_count', $live);
            $connection->setAttribute('trashed_forms_count', max(0, ($allFormCounts[$connection->id] ?? 0) - $live));
        });

        // A workspace with nothing stored learns nothing from this list, so it
        // keeps the plan-limit denial the upgrade prompt is built on. One that
        // *does* hold credentials must always be able to see them, whatever
        // its plan or the pilot allowlist say — otherwise cancelling a
        // subscription, or ending a pilot the documented way, leaves the
        // customer's accounting keys stored with no way to reach the only
        // endpoint that revokes them.
        if ($connections->isEmpty()) {
            MorningAvailability::assertAvailable($workspace);
        }

        return response()->json([
            'data' => MorningConnectionResource::collection($connections),
        ]);
    }

    public function show(Workspace $workspace, MorningConnection $morningConnection): JsonResponse
    {
        $this->guardStoredConnection($workspace, $morningConnection, 'view');

        return response()->json(['data' => new MorningConnectionResource($morningConnection)]);
    }

    /**
     * Ask Formy support to set the Morning connection up for this workspace.
     *
     * Deliberately without the availability gate and without the admin check.
     * A workspace asking for the integration to be turned on is, by
     * definition, one that may not have it yet — gating the request on the
     * feature it is requesting would make the button unreachable for exactly
     * the people it exists for. Nothing here reads or writes credentials; it
     * only sends an email, so workspace membership is the right bar, plus a
     * verified email because support connects Morning on the strength of it.
     */
    public function requestSetup(Request $request, Workspace $workspace): JsonResponse
    {
        $this->authorize('view', $workspace);
        // FORMY-SEC-1c: support sets the connection up on this request, so an
        // account that never verified its email cannot ask for one.
        EmailVerificationGate::assertCanConnectMorning($request->user());

        $recipients = $this->resolveSupportRecipients();
        if (count($recipients) === 0) {
            Log::warning('Morning setup request rejected: no support recipient configured.', [
                'workspace_id' => $workspace->id,
            ]);

            return response()->json([
                'message' => trans('messages.morning.setup_request.unavailable', [
                    'email' => (string) config('formy.support_email'),
                ]),
            ], 503);
        }

        $user = $request->user();
        $form = $this->resolveRequestForm($request, $workspace);
        $reason = $this->resolveRequestReason($request);

        Mail::to($recipients)->send(new MorningSetupRequestMail(
            requester: [
                'id' => $user?->id,
                'name' => $user?->name,
                'email' => $user?->email,
            ],
            workspace: [
                'id' => $workspace->id,
                'name' => $workspace->name,
                'plan' => $workspace->plan_tier,
            ],
            context: [
                'form_id' => $form?->id,
                'form_title' => $form?->title,
                'reason' => $reason,
                'ip' => $request->ip(),
                'user_agent' => substr((string) $request->userAgent(), 0, 500),
                'submitted_at' => Carbon::now()->toIso8601String(),
            ],
        ));

        return response()->json([
            'message' => trans('messages.morning.setup_request.sent'),
        ], 202);
    }

    /**
     * Rename only.
     *
     * Credentials only ever arrive by approval, and the environment is
     * immutable: repointing a connection from sandbox to production would
     * silently re-target every form already using it, and every historical
     * issuance would misdescribe where its document lives.
     */
    public function update(Request $request, Workspace $workspace, MorningConnection $morningConnection): JsonResponse
    {
        $this->guardConnection($workspace, $morningConnection, 'update');

        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
        ]);

        $morningConnection->forceFill([
            'name' => $data['name'],
            'updated_by' => $request->user()->id,
        ])->save();

        return response()->json([
            'message' => trans('messages.morning.connection_saved'),
            'data' => new MorningConnectionResource($morningConnection),
        ]);
    }

    /**
     * Prove the stored credentials work and record which business they point
     * at ("check again"). Deliberately available on a pending or invalid
     * connection: after renewing a Morning subscription, this is how an owner
     * gets back to issuing without reconnecting.
     */
    public function test(Workspace $workspace, MorningConnection $morningConnection): JsonResponse
    {
        $this->guardConnection($workspace, $morningConnection, 'manageCredentials');

        try {
            (new MorningConnectionVerifier())->verify($morningConnection);
        } catch (MorningApiException $e) {
            return response()->json([
                'message' => $e->getMessage(),
                'outcome' => $e->outcome->value,
                'error_code' => $e->errorCode,
                'data' => new MorningConnectionResource($morningConnection->fresh()),
            ], 422);
        }

        return response()->json([
            'message' => trans('messages.morning.connection_verified'),
            'data' => new MorningConnectionResource($morningConnection->fresh()),
        ]);
    }

    /**
     * Disconnect: stop future writes, keep the audit trail.
     *
     * Soft delete plus an explicit revoked status. Historical issuances keep
     * pointing at a row that still explains which business and credential
     * version produced each document — hard-deleting it would orphan fiscal
     * records the customer may need years later.
     */
    public function destroy(Request $request, Workspace $workspace, MorningConnection $morningConnection): JsonResponse
    {
        $this->guardStoredConnection($workspace, $morningConnection, 'delete');

        // Whether Morning was also asked to remove the connection is not in
        // the answer: it depends on whether the same Morning account is
        // connected elsewhere in Formy, which this workspace must not learn.
        app(MorningConnectionDisconnector::class)->disconnect($morningConnection, $request->user());

        return response()->json(['message' => trans('messages.morning.connection_disconnected')]);
    }

    /**
     * What disconnecting would stop, for the confirmation an owner reads
     * first. Outside the availability gate like disconnecting itself.
     */
    public function disconnectImpact(Workspace $workspace, MorningConnection $morningConnection): JsonResponse
    {
        $this->guardStoredConnection($workspace, $morningConnection, 'view');

        return response()->json(['data' => app(MorningConnectionForms::class)->impact($morningConnection)]);
    }

    /**
     * Finish a reconnect: point every form that used this connection at the
     * new one. Both must be in this workspace and environment, and the new
     * one must be verified. The forms keep issuing — the owner's explicit
     * confirmation, after seeing both connections' business details, is the
     * check that they belong to the same business.
     */
    public function moveForms(Request $request, Workspace $workspace, MorningConnection $morningConnection): JsonResponse
    {
        $this->guardConnection($workspace, $morningConnection, 'update');

        $data = $request->validate([
            'to_connection_id' => ['required', 'integer'],
            'confirm' => ['accepted'],
        ]);

        $target = MorningConnection::query()
            ->where('workspace_id', $workspace->id)
            ->find((int) $data['to_connection_id']);

        abort_if($target === null, 404, trans('messages.morning.connection_not_found'));
        $this->authorize('update', $target);

        abort_if((int) $target->id === (int) $morningConnection->id, 422, trans('messages.morning.partner.move.same_connection'));
        abort_unless($target->environment === $morningConnection->environment, 422, trans('messages.morning.partner.move.environment_mismatch'));
        abort_unless($target->isUsable(), 422, trans('messages.morning.partner.move.target_not_ready'));

        $moved = app(MorningConnectionForms::class)->move($morningConnection, $target);

        return response()->json([
            'message' => trans_choice('messages.morning.partner.move.done', $moved, ['count' => $moved]),
            'moved' => $moved,
        ]);
    }

    /**
     * Render a made-up quotation through this connection so the owner can
     * see which business it belongs to. Creates nothing at Morning.
     */
    public function samplePreview(Workspace $workspace, MorningConnection $morningConnection): JsonResponse
    {
        $this->guardConnection($workspace, $morningConnection, 'view');
        abort_unless($morningConnection->isUsable(), 422, trans('messages.morning.partner.sample.not_ready'));

        try {
            $document = app(MorningSamplePreview::class)->render($morningConnection);
        } catch (MorningApiException $e) {
            $fresh = $morningConnection->fresh();
            $stopped = $fresh !== null && !$fresh->isUsable();

            // The sample is made-up and fixed, so its failure is never the
            // owner's configuration: it is the connection or Morning.
            app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_SAMPLE_FAILED, [
                'connection_id' => $morningConnection->id,
                'workspace_id' => $workspace->id,
                'environment' => $morningConnection->environment,
                'code' => $e->errorCode,
                'status' => $e->status,
                'outcome' => $e->outcome->value,
                'connection_stopped' => $stopped,
            ]);

            // A refused key marks the connection invalid on the way out — the
            // live test's key deleted inside Morning surfaced exactly here.
            // "Try again in a moment" would then be wrong, so the answer says
            // the connection stopped and carries it, for the screen to show
            // the fix.
            if ($stopped) {
                return response()->json([
                    'message' => trans('messages.morning.partner.sample.connection_stopped'),
                    'error_code' => $e->errorCode,
                    'connection' => new MorningConnectionResource($fresh),
                ], 422);
            }

            return response()->json([
                'message' => trans('messages.morning.partner.sample.failed'),
                'error_code' => $e->errorCode,
            ], 422);
        }

        return response()->json(['data' => $document]);
    }

    private function guardWorkspace(Workspace $workspace): void
    {
        $this->authorize('view', $workspace);
        MorningAvailability::assertAvailable($workspace);
    }

    /**
     * Support mailbox for setup requests, falling back to the deployment's
     * admin list so a request is never silently dropped.
     *
     * @return list<string>
     */
    private function resolveSupportRecipients(): array
    {
        $support = config('formy.support_email');
        if (is_string($support) && trim($support) !== '') {
            return array_values(array_filter(array_map('trim', explode(',', $support))));
        }

        $admin = (array) config('opnform.admin_emails', []);

        return array_values(array_filter(array_map('trim', $admin)));
    }

    /**
     * Optional "which form was I editing" context, scoped to the workspace so
     * the id in the body cannot be used to read another workspace's titles.
     */
    /**
     * Which answer the owner got when connecting failed, so support starts
     * from the right place. Only the machine words the connect screen sends;
     * anything else is dropped rather than mailed.
     */
    private function resolveRequestReason(Request $request): ?string
    {
        $reason = $request->input('reason');

        if (!is_string($reason)) {
            return null;
        }

        $known = array_merge(
            array_map(fn (MorningPartnerRequestOutcome $outcome) => $outcome->value, MorningPartnerRequestOutcome::cases()),
            [
                MorningPartnerCallbackResult::EMAIL_MISMATCH,
                MorningPartnerCallbackResult::IDENTITY_MISMATCH,
                MorningEmailOwnershipException::THROTTLED,
                MorningEmailOwnershipException::LOCKED,
                'refused',
                'network',
                'callback_overdue',
            ],
        );

        return in_array($reason, $known, true) ? $reason : null;
    }

    private function resolveRequestForm(Request $request, Workspace $workspace): ?Form
    {
        $formId = $request->input('form_id');
        if (! is_numeric($formId)) {
            return null;
        }

        return Form::where('workspace_id', $workspace->id)->find((int) $formId);
    }

    /**
     * Guard an action that only observes or retires stored credentials.
     *
     * Deliberately without the availability gate. `assertAvailable` fails when
     * the deployment switch is off, when the workspace falls outside the pilot
     * allowlist, and when the plan feature lapses — and `destroy` is the only
     * writer of `STATUS_REVOKED` anywhere in the application. Gating it would
     * mean a customer who cancels can no longer revoke their own accounting
     * credentials, and that ending a pilot the documented way leaves that
     * customer's keys stored with nothing able to retire them.
     *
     * Reading is ungated for the same reason: you cannot revoke what you
     * cannot list, and `MorningConnection::STATUS_PLAN_PAUSED` has described
     * exactly this state since the model was written.
     *
     * Nothing widens. The workspace policy still applies, `index` still
     * asserts admin, `guardStoredConnection` still scopes by workspace id and
     * runs the connection policy, and `MorningConnectionResource` never
     * carries a key id or secret. Everything that exercises credentials or
     * changes what issues — update, test, move-forms, sample-preview — keeps
     * the full gate.
     */
    private function guardStoredWorkspace(Workspace $workspace): void
    {
        $this->authorize('view', $workspace);
    }

    private function assertAdmin(Workspace $workspace): void
    {
        abort_unless(
            $workspace->isAdminUser(auth()->user()),
            403,
            trans('messages.morning.admin_only'),
        );
    }

    /**
     * Resolve a connection strictly within the given workspace.
     *
     * The 404 on mismatch is what stops an admin of workspace A from reading
     * or rotating workspace B's credentials by guessing an id; the policy
     * alone would not be enough, because it authorizes against the
     * *connection's* own workspace rather than the one in the URL.
     */
    private function guardConnection(Workspace $workspace, MorningConnection $connection, string $ability): void
    {
        $this->guardWorkspace($workspace);
        $this->assertConnectionInWorkspace($workspace, $connection, $ability);
    }

    /** @see self::guardStoredWorkspace() for why availability is not asserted. */
    private function guardStoredConnection(Workspace $workspace, MorningConnection $connection, string $ability): void
    {
        $this->guardStoredWorkspace($workspace);
        $this->assertConnectionInWorkspace($workspace, $connection, $ability);
    }

    private function assertConnectionInWorkspace(Workspace $workspace, MorningConnection $connection, string $ability): void
    {
        abort_unless(
            $connection->workspace_id === $workspace->id,
            404,
            trans('messages.morning.connection_not_found'),
        );

        $this->authorize($ability, $connection);
    }
}
