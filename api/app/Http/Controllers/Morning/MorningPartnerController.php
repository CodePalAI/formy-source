<?php

namespace App\Http\Controllers\Morning;

use App\Http\Controllers\Controller;
use App\Http\Resources\Morning\MorningPartnerAttemptResource;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningPartnerConnectionAttempt;
use App\Models\Workspace;
use App\Service\Auth\EmailVerificationGate;
use App\Service\Morning\MorningAvailability;
use App\Service\Morning\Partner\MorningEmailOwnership;
use App\Service\Morning\Partner\MorningEmailOwnershipException;
use App\Service\Morning\Partner\MorningPartnerAccess;
use App\Service\Morning\Partner\MorningPartnerConnector;
use App\Service\Morning\Partner\MorningPartnerRequestOutcome;
use App\Service\Morning\Partner\MorningPartnerRequestResult;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Connecting Morning by approval, from the owner's side.
 *
 * `connect` tells the screen what to offer; `store` asks Morning to email the
 * owner an approval link; `show` is what the screen polls while it waits;
 * `cancel` and `resend` are the owner changing their mind or not finding the
 * email. The approval itself arrives at MorningPartnerCallbackController.
 *
 * Asking Morning for anything is gated like every other Morning write
 * (availability, then admin, then MorningPartnerAccess). Reading or
 * cancelling a request is not gated on availability, for the same reason
 * listing and revoking connections is not: retreating must always work.
 */
class MorningPartnerController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    public function connect(Request $request, Workspace $workspace, MorningPartnerAccess $access): JsonResponse
    {
        $this->authorize('view', $workspace);

        $user = $request->user();
        $mode = $access->mode($workspace, $user);
        $data = ['mode' => $mode];

        if (in_array($mode, [MorningPartnerAccess::MODE_APPROVAL, MorningPartnerAccess::MODE_HELP], true)) {
            $environments = $mode === MorningPartnerAccess::MODE_APPROVAL ? $access->environmentsFor($user) : [];
            $latest = $this->latestRelevantAttempt($workspace);

            $data += [
                'environments' => $environments,
                // Only ever true for the person looking: it is what shows them
                // the environment picker and the test switches.
                'staff' => $access->isStaff($user),
                'default_email' => $user->email,
                'attempt' => $latest ? new MorningPartnerAttemptResource($latest) : null,
                // A code this person is still waiting on, so a reload lands
                // back on the code step instead of sending another one.
                'email_code' => $mode === MorningPartnerAccess::MODE_APPROVAL
                    ? app(MorningEmailOwnership::class)->outstanding($user, $workspace)
                    : null,
            ];
        }

        return response()->json(['data' => $data]);
    }

    public function store(
        Request $request,
        Workspace $workspace,
        MorningPartnerAccess $access,
        MorningPartnerConnector $connector,
    ): JsonResponse {
        $this->authorize('view', $workspace);
        MorningAvailability::assertAvailable($workspace);
        $this->assertAdmin($workspace);
        // FORMY-SEC-1c: only a verified owner may attach a Morning account.
        EmailVerificationGate::assertCanConnectMorning($request->user());

        $data = $request->validate([
            'email' => ['required', 'string', 'email:rfc', 'max:254'],
            'environment' => ['nullable', Rule::in([
                MorningConnection::ENVIRONMENT_SANDBOX,
                MorningConnection::ENVIRONMENT_PRODUCTION,
            ])],
            'reconnect_connection_id' => ['nullable', 'integer'],
            'email_code' => ['nullable', 'string', 'max:32'],
        ]);

        $user = $request->user();
        $environment = $this->resolveEnvironment($access, $user, $data['environment'] ?? null);

        $reconnect = null;
        if (!empty($data['reconnect_connection_id'])) {
            $reconnect = MorningConnection::query()
                ->where('workspace_id', $workspace->id)
                ->find((int) $data['reconnect_connection_id']);
            abort_if($reconnect === null, 404, trans('messages.morning.connection_not_found'));
        }

        // Nothing reaches Morning until the requester has shown the address is
        // theirs: their own verified login, or a code sent to it. Every answer
        // that could say anything about the address comes after this.
        $ownership = app(MorningEmailOwnership::class);
        if ($ownership->requiresProof($user, $workspace, $data['email'])) {
            $proof = $this->proveOwnership($ownership, $user, $workspace, $data['email'], $data['email_code'] ?? null);

            if ($proof !== null) {
                return $proof;
            }
        }

        return $this->respond($connector->request(
            $workspace,
            $user,
            $data['email'],
            $environment,
            $reconnect,
        ));
    }

    public function show(Workspace $workspace, MorningPartnerConnectionAttempt $attempt): JsonResponse
    {
        $this->guardAttempt($workspace, $attempt);

        return response()->json(['data' => new MorningPartnerAttemptResource($attempt)]);
    }

    public function cancel(Request $request, Workspace $workspace, MorningPartnerConnectionAttempt $attempt, MorningPartnerConnector $connector): JsonResponse
    {
        $this->guardAttempt($workspace, $attempt);

        $connector->cancel($attempt, $request->user());
        $current = $attempt->fresh();

        // The approval may have won the race. Say what is true and hand back
        // the request as it is, so the screen shows the connection it made.
        return response()->json([
            'message' => trans($current->status === MorningPartnerConnectionAttempt::STATUS_CONSUMED
                ? 'messages.morning.partner.cancel_too_late'
                : 'messages.morning.partner.cancelled'),
            'data' => new MorningPartnerAttemptResource($current),
        ]);
    }

    /**
     * "I can't find the email." A new request for the same email; the old one
     * stays valid too, so whichever email the owner opens works.
     */
    public function resend(
        Request $request,
        Workspace $workspace,
        MorningPartnerConnectionAttempt $attempt,
        MorningPartnerAccess $access,
        MorningPartnerConnector $connector,
    ): JsonResponse {
        $this->guardAttempt($workspace, $attempt);
        MorningAvailability::assertAvailable($workspace);
        EmailVerificationGate::assertCanConnectMorning($request->user());

        // Only a request that is still open, ran out, or was refused can be
        // sent again; anything else starts over from the address.
        abort_unless(in_array($attempt->displayStatus(), [
            MorningPartnerConnectionAttempt::STATUS_PENDING,
            MorningPartnerConnectionAttempt::STATUS_EXPIRED,
            MorningPartnerConnectionAttempt::STATUS_FAILED,
        ], true), 409, trans('messages.morning.partner.resend_unavailable'));

        $user = $request->user();
        $environment = $this->resolveEnvironment($access, $user, (string) $attempt->environment);

        // The address was proven by whoever sent the first request, maybe a
        // day ago or by another admin. Whoever asks again proves it too.
        $ownership = app(MorningEmailOwnership::class);
        if ($ownership->requiresProof($user, $workspace, (string) $attempt->email)) {
            $proof = $this->proveOwnership($ownership, $user, $workspace, (string) $attempt->email, null);

            if ($proof !== null) {
                // The code comes back through store(), which needs to know
                // this was a reconnect.
                return $proof->setData($proof->getData(true) + ['reconnect_connection_id' => $attempt->reconnect_connection_id]);
            }
        }

        return $this->respond($connector->request(
            $workspace,
            $user,
            (string) $attempt->email,
            $environment,
            $attempt->reconnectConnection()->whereNull('deleted_at')->first(),
        ));
    }

    private function respond(MorningPartnerRequestResult $result): JsonResponse
    {
        // Every Morning answer is a 2xx or a 422 with an `outcome`, never a
        // 5xx: the client treats 5xx as an outage of Formy itself, and
        // "Morning said no" is not that.
        $status = match ($result->outcome) {
            MorningPartnerRequestOutcome::SENT => $result->reused ? 200 : 201,
            MorningPartnerRequestOutcome::ALREADY_PENDING => $result->attempt ? 200 : 422,
            // Kept waiting in case Morning did send the email.
            MorningPartnerRequestOutcome::MORNING_UNAVAILABLE => $result->attempt ? 202 : 422,
            default => 422,
        };

        return response()->json([
            'outcome' => $result->outcome->value,
            'message' => $result->message(),
            'data' => $result->attempt ? new MorningPartnerAttemptResource($result->attempt) : null,
        ], $status);
    }

    /**
     * Send a code, or check the one typed back. Null means the address is now
     * proven and the request may go on to Morning.
     */
    private function proveOwnership(
        MorningEmailOwnership $ownership,
        $user,
        Workspace $workspace,
        string $email,
        ?string $code,
    ): ?JsonResponse {
        $email = MorningPartnerConnectionAttempt::normalizeEmail($email);

        try {
            if ($code === null || trim($code) === '') {
                $sent = $ownership->sendCode($user, $workspace, $email);

                return response()->json([
                    'outcome' => 'email_code_sent',
                    'message' => trans('messages.morning.partner.ownership.sent'),
                    'email' => $email,
                    'expires_in' => $sent['expires_in'],
                    'resend_in' => $sent['resend_in'],
                    'data' => null,
                ], 202);
            }

            $ownership->confirm($user, $workspace, $email, $code);

            return null;
        } catch (MorningEmailOwnershipException $e) {
            return response()->json([
                'outcome' => $e->reason,
                'message' => trans('messages.morning.partner.ownership.' . $e->reason),
                'email' => $email,
                'retry_after' => $e->retryAfter,
                'attempts_left' => $e->attemptsLeft,
                'data' => null,
            ], $e->httpStatus());
        }
    }

    private function resolveEnvironment(MorningPartnerAccess $access, $user, ?string $requested): string
    {
        $environments = $access->environmentsFor($user);

        abort_if($environments === [], 403, trans('messages.morning.partner.not_open_yet'));

        $environment = $requested ?? $environments[0];

        abort_unless(in_array($environment, $environments, true), 403, trans('messages.morning.partner.environment_not_allowed'));

        return $environment;
    }

    /**
     * The request the screen should resume on reload: one still waiting (or
     * one whose window just closed, so it can say so), or one that connected
     * in the last few minutes, so a slow check is still shown as a check.
     */
    private function latestRelevantAttempt(Workspace $workspace): ?MorningPartnerConnectionAttempt
    {
        $attempt = MorningPartnerConnectionAttempt::query()
            ->where('workspace_id', $workspace->id)
            ->whereIn('status', [
                MorningPartnerConnectionAttempt::STATUS_PENDING,
                MorningPartnerConnectionAttempt::STATUS_CONSUMED,
            ])
            ->whereNotNull('request_sent_at')
            ->latest('id')
            ->first();

        if ($attempt === null) {
            return null;
        }

        if ($attempt->status === MorningPartnerConnectionAttempt::STATUS_CONSUMED) {
            return $attempt->consumed_at?->gt(now()->subMinutes(15)) ? $attempt : null;
        }

        return $attempt->expires_at?->gt(now()->subDays(7)) ? $attempt : null;
    }

    private function guardAttempt(Workspace $workspace, MorningPartnerConnectionAttempt $attempt): void
    {
        $this->authorize('view', $workspace);
        $this->assertAdmin($workspace);

        abort_unless((int) $attempt->workspace_id === (int) $workspace->id, 404, trans('messages.morning.partner.request_not_found'));
    }

    private function assertAdmin(Workspace $workspace): void
    {
        abort_unless(
            $workspace->isAdminUser(auth()->user()),
            403,
            trans('messages.morning.admin_only'),
        );
    }
}
