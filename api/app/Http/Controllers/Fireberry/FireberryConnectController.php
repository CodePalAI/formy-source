<?php

namespace App\Http\Controllers\Fireberry;

use App\Http\Controllers\Controller;
use App\Service\Fireberry\Auth\FireberryCodeException;
use App\Service\Fireberry\Auth\FireberrySessionIssuer;
use App\Service\Fireberry\Connect\ConnectOutcome;
use App\Service\Fireberry\Connect\FireberryConnectException;
use App\Service\Fireberry\Connect\FireberryConnectService;
use App\Service\Fireberry\FireberryAvailability;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * Signing in from inside Fireberry: the emailed code, and the popup.
 *
 * Public by necessity (nobody is signed in yet) and throttled per address
 * and network. Responses never say whether an email has a Formy account;
 * the outcome is decided only after the email is proven.
 */
class FireberryConnectController extends Controller
{
    public function __construct(private readonly FireberryConnectService $service)
    {
    }

    public function start(Request $request): JsonResponse
    {
        $claim = $this->claim($request, requireEmail: true);

        return $this->guard(function () use ($claim) {
            $started = $this->service->startCode($claim);

            return response()->json([
                'attempt_id' => $started['attempt']->id,
                'email' => self::maskEmail((string) $started['attempt']->email),
                'resend_after' => $started['resend_after'],
                'expires_in' => $started['expires_in'],
            ], 201);
        });
    }

    public function resend(Request $request): JsonResponse
    {
        $data = $request->validate(['attempt_id' => ['required', 'uuid']]);

        return $this->guard(fn () => response()->json($this->service->resendCode($data['attempt_id'])));
    }

    public function verify(Request $request): JsonResponse
    {
        $data = $request->validate([
            'attempt_id' => ['required', 'uuid'],
            'code' => ['required', 'string', 'max:12'],
            'workspace_id' => ['nullable', 'integer'],
        ]);

        return $this->guard(fn () => $this->outcome(
            $this->service->verifyCode($data['attempt_id'], $data['code'], $data['workspace_id'] ?? null),
        ));
    }

    public function finish(Request $request): JsonResponse
    {
        $data = $request->validate([
            'attempt_id' => ['required', 'uuid'],
            'finish_token' => ['required', 'string', 'size:48'],
            'workspace_id' => ['required', 'integer'],
        ]);

        return $this->guard(fn () => $this->outcome(
            $this->service->finish($data['attempt_id'], $data['finish_token'], (int) $data['workspace_id']),
        ));
    }

    public function popup(Request $request): JsonResponse
    {
        $claim = $this->claim($request, requireEmail: false);
        $origin = (string) $request->headers->get('Origin', '');

        return $this->guard(function () use ($claim, $origin) {
            $started = $this->service->startPopup($claim, $origin);
            $front = rtrim((string) (config('app.front_url') ?: config('app.url')), '/');

            return response()->json([
                'attempt_id' => $started['attempt']->id,
                'state' => $started['state'],
                // The state rides in the fragment: never sent to a server,
                // never in a log line or a Referer header.
                'approval_url' => $front . '/fireberry/connect#state=' . $started['state'],
                'expires_at' => $started['attempt']->expires_at?->toIso8601String(),
            ], 201);
        });
    }

    public function popupExchange(Request $request): JsonResponse
    {
        $data = $request->validate([
            'attempt_id' => ['required', 'uuid'],
            'state' => ['required', 'string', 'size:48'],
            'code' => ['nullable', 'string', 'size:48', 'alpha_num'],
        ]);

        return $this->guard(function () use ($data) {
            $result = $this->service->exchangePopup($data['attempt_id'], $data['state'], $data['code'] ?? null);

            if (is_string($result)) {
                return response()->json(['status' => $result], 202);
            }

            return $this->outcome($result);
        });
    }

    public function popupCancel(Request $request): JsonResponse
    {
        $data = $request->validate([
            'attempt_id' => ['required', 'uuid'],
            'state' => ['required', 'string', 'size:48'],
        ]);

        $this->service->cancelPopup($data['attempt_id'], $data['state']);

        return response()->json(['status' => 'cancelled']);
    }

    private function outcome(ConnectOutcome $outcome): JsonResponse
    {
        if ($outcome->status === ConnectOutcome::CHOOSE_WORKSPACE) {
            return response()->json([
                'status' => $outcome->status,
                'attempt_id' => $outcome->attemptId,
                'finish_token' => $outcome->finishToken,
                'workspaces' => $outcome->workspaces,
            ], 200)->header('Cache-Control', 'no-store');
        }

        return FireberrySessionIssuer::make()->respond($outcome->identity, $outcome->connection, [
            'status' => $outcome->status,
            'created_account' => $outcome->createdAccount,
        ]);
    }

    /** @return array{org_id:string, user_id:string, full_name:?string, email:?string} */
    private function claim(Request $request, bool $requireEmail): array
    {
        $data = $request->validate([
            'org_id' => ['required', 'string', 'max:64'],
            'user_id' => ['required', 'string', 'max:64'],
            'full_name' => ['nullable', 'string', 'max:255'],
            'email' => [$requireEmail ? 'required' : 'nullable', 'string', 'email:rfc', 'max:255'],
        ]);

        if (! FireberryAvailability::isGuid($data['org_id']) || ! FireberryAvailability::isGuid($data['user_id'])) {
            throw ValidationException::withMessages(['org_id' => trans('fireberry.errors.invalid_identity')]);
        }

        return [
            'org_id' => $data['org_id'],
            'user_id' => $data['user_id'],
            'full_name' => $data['full_name'] ?? null,
            'email' => $data['email'] ?? null,
        ];
    }

    private function guard(callable $action): JsonResponse
    {
        try {
            return $action();
        } catch (FireberryConnectException $exception) {
            return response()->json([
                'message' => $exception->message(),
                'code' => 'fireberry.' . $exception->reason,
            ], $exception->status);
        } catch (FireberryCodeException $exception) {
            return $this->codeError($exception);
        }
    }

    private function codeError(FireberryCodeException $exception): JsonResponse
    {
        return match ($exception->reason) {
            'cooldown' => response()->json([
                'message' => trans('fireberry.errors.code_cooldown', ['seconds' => $exception->retryAfter ?? 30]),
                'code' => 'fireberry.code_cooldown',
                'retry_after' => $exception->retryAfter,
            ], 429)->header('Retry-After', (string) ($exception->retryAfter ?? 30)),
            'invalid' => response()->json([
                'message' => ($exception->attemptsLeft ?? 0) > 0
                    ? trans('fireberry.errors.code_invalid', ['attempts' => $exception->attemptsLeft])
                    : trans('fireberry.errors.code_invalid_last'),
                'code' => 'fireberry.code_invalid',
                'attempts_left' => $exception->attemptsLeft,
            ], 422),
            'too_many_attempts' => response()->json([
                'message' => trans('fireberry.errors.code_too_many_attempts'),
                'code' => 'fireberry.code_too_many_attempts',
            ], 429),
            default => response()->json([
                'message' => trans('fireberry.errors.code_expired'),
                'code' => 'fireberry.code_expired',
            ], 422),
        };
    }

    /** "to•••@formy.co.il": enough to recognise, not enough to harvest. */
    public static function maskEmail(string $email): string
    {
        [$local, $domain] = array_pad(explode('@', $email, 2), 2, '');
        $visible = mb_substr($local, 0, min(2, max(1, mb_strlen($local) - 1)));

        return $visible . '•••@' . $domain;
    }
}
