<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Jobs\Auth\SendEmailVerificationLink;
use App\Models\EmailVerificationEvent;
use App\Models\User;
use App\Service\Auth\EmailVerificationCodeException;
use App\Service\Auth\EmailVerificationCodeService;
use App\Service\Auth\EmailVerificationSender;
use App\Service\Auth\EmailChangedDuringVerificationException;
use App\Service\Auth\EmailVerificationService;
use App\Service\Auth\EmailVerificationTelemetry;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Throwable;

class VerificationController extends Controller
{
    /**
     * Create a new controller instance.
     *
     * @return void
     */
    public function __construct()
    {
        $this->middleware('throttle:30,1,email-verification-open:')->only('open');
        $this->middleware('throttle:6,1,email-verification-verify:')->only('verify');
        $this->middleware('throttle:6,1,email-verification-resend:')->only('resend');
        // Tighter than `resend` on issuance (a code is a mail per call) and
        // looser on confirmation, which a user retypes after a typo. The
        // service enforces its own per-address cooldown and attempt counter on
        // top of these per-IP limits.
        $this->middleware('throttle:6,1,email-verification-code-request:')->only('requestCode');
        $this->middleware('throttle:12,1,email-verification-code-confirm:')->only('confirmCode');
    }

    public function open(
        Request $request,
        User $user,
        EmailVerificationTelemetry $telemetry,
    ) {
        $attemptId = $request->query('attempt');
        $telemetry->recordForAttempt($user, $attemptId, EmailVerificationEvent::PAGE_OPENED);

        if (! $this->hasValidSignature($request)) {
            $telemetry->recordForAttempt(
                $user,
                $attemptId,
                EmailVerificationEvent::VERIFICATION_FAILED,
                ['reason' => 'invalid_or_expired_signature'],
                'invalid_or_expired_signature',
            );

            return response()->json([
                'status' => trans('verification.invalid'),
            ], 400);
        }

        return response()->noContent();
    }

    /**
     * Mark the user's email address as verified.
     *
     * @param  \App\User  $user
     * @return \Illuminate\Http\JsonResponse
     */
    public function verify(
        Request $request,
        User $user,
        EmailVerificationService $emailVerification,
        EmailVerificationTelemetry $telemetry,
    ) {
        $attemptId = $request->query('attempt');

        if (! $this->hasValidSignature($request)) {
            $telemetry->recordForAttempt(
                $user,
                $attemptId,
                EmailVerificationEvent::VERIFICATION_FAILED,
                ['reason' => 'invalid_or_expired_signature'],
                'invalid_or_expired_signature',
            );

            return response()->json([
                'status' => trans('verification.invalid'),
            ], 400);
        }

        // A valid signature only proves the link was issued by us for this user
        // id -- not that it was mailed to the address the account currently
        // points at. Re-check the bound address so a link that proved ownership
        // of one email cannot be redeemed after the account is switched to
        // another. Links minted before this param existed carry no hash and are
        // rejected rather than trusted.
        if (! hash_equals(sha1($user->getEmailForVerification()), (string) $request->query('hash'))) {
            $telemetry->recordForAttempt(
                $user,
                $attemptId,
                EmailVerificationEvent::VERIFICATION_FAILED,
                ['reason' => 'email_hash_mismatch'],
                'email_hash_mismatch',
            );

            return response()->json([
                'status' => trans('verification.invalid'),
            ], 400);
        }

        try {
            $changed = $emailVerification->verify($user, $user->getEmailForVerification());
        } catch (EmailChangedDuringVerificationException) {
            // The address changed after the hash above was checked: the link
            // proved the old one, so it is as invalid as a mismatched hash.
            $telemetry->recordForAttempt(
                $user,
                $attemptId,
                EmailVerificationEvent::VERIFICATION_FAILED,
                ['reason' => 'email_changed'],
                'email_changed',
            );

            return response()->json([
                'status' => trans('verification.invalid'),
            ], 400);
        } catch (Throwable $exception) {
            $telemetry->recordForAttempt(
                $user,
                $attemptId,
                EmailVerificationEvent::VERIFICATION_FAILED,
                ['reason' => 'server_error', 'exception' => $exception::class],
                'server_error',
            );

            throw $exception;
        }

        $telemetry->recordForAttempt(
            $user,
            $attemptId,
            EmailVerificationEvent::VERIFICATION_SUCCEEDED,
            ['changed' => $changed],
        );

        if (! $changed) {
            return response()->json([
                'status' => trans('verification.already_verified'),
            ]);
        }

        return response()->json([
            'status' => trans('verification.verified'),
        ]);
    }

    /**
     * Resend the email verification notification.
     *
     * @return \Illuminate\Http\JsonResponse
     */
    public function resend(Request $request)
    {
        $this->validate($request, [
            'email' => 'required|email',
            'source' => [
                'nullable',
                Rule::in([
                    EmailVerificationSender::SOURCE_WELCOME,
                    EmailVerificationSender::SOURCE_DASHBOARD,
                    EmailVerificationSender::SOURCE_FORM_CREATION,
                    EmailVerificationSender::SOURCE_PUBLISH_GATE,
                    EmailVerificationSender::SOURCE_VERIFICATION_PAGE,
                    EmailVerificationSender::SOURCE_UNKNOWN,
                ]),
            ],
        ]);

        // Emails are persisted lowercased (RegisterController, ExternalUserFactory)
        // and Postgres compares case-sensitively, so an address retyped with
        // different capitalization — which mobile keyboards do by default on
        // the first character — would not match. Normalize before the lookup.
        //
        // Every caller gets the same answer, and the lookup runs after the
        // response (SendEmailVerificationLink): this endpoint is public, and
        // "no such user" / "already verified" answers told anyone which
        // addresses hold a Formy account, the way the reset form used to.
        $email = strtolower(trim((string) $request->input('email')));
        $source = $request->string('source')->toString() ?: EmailVerificationSender::SOURCE_UNKNOWN;

        if (config('queue.default') === 'sync') {
            SendEmailVerificationLink::dispatchAfterResponse($email, $source);
        } else {
            SendEmailVerificationLink::dispatch($email, $source);
        }

        return response()->json(['status' => trans('verification.sent_if_needed')]);
    }

    /**
     * Mail a short code to the signed-in user.
     *
     * Authenticated, and deliberately takes no email address: the address is
     * read off the session user, so this endpoint cannot be pointed at somebody
     * else's inbox. That is the difference from `resend()` above, which is
     * public and therefore has to look the user up.
     */
    public function requestCode(Request $request, EmailVerificationCodeService $codes)
    {
        $user = $request->user();

        if ($user->hasVerifiedEmail()) {
            return response()->json(['status' => trans('verification.already_verified')]);
        }

        try {
            // `keep_live`: the gate opening, which keeps a code already mailed
            // (the welcome email's) rather than replacing it.
            return response()->json($codes->requestCode($user, $request->boolean('keep_live')));
        } catch (EmailVerificationCodeException $e) {
            return response()->json([
                'reason' => $e->reason,
                'retry_after' => $e->retryAfter,
                'message' => trans('verification.code.cooldown', ['seconds' => $e->retryAfter]),
            ], 429);
        }
    }

    /** Confirm a code and verify the signed-in user's address. */
    public function confirmCode(Request $request, EmailVerificationCodeService $codes, EmailVerificationTelemetry $telemetry)
    {
        $this->validate($request, [
            'code' => 'required|string|max:12',
        ]);

        $user = $request->user();

        if ($user->hasVerifiedEmail()) {
            return response()->json(['status' => trans('verification.already_verified')]);
        }

        try {
            $codes->confirmCode($user, (string) $request->input('code'));
        } catch (EmailVerificationCodeException $e) {
            return response()->json([
                'reason' => $e->reason,
                'attempts_left' => $e->attemptsLeft,
                'message' => trans('verification.code.' . $e->reason),
            ], 422);
        } catch (EmailChangedDuringVerificationException) {
            // The code proved the address it was mailed to, and the account
            // has moved to another since. Answered as a wrong code; the code
            // is spent, so a new one goes to the new address.
            try {
                $telemetry->record(
                    $user,
                    (string) Str::uuid(),
                    EmailVerificationEvent::VERIFICATION_FAILED,
                    EmailVerificationSender::SOURCE_PUBLISH_GATE,
                    metadata: ['method' => 'code', 'reason' => 'email_changed'],
                );
            } catch (Throwable $exception) {
                report($exception);
            }

            return response()->json([
                'reason' => EmailVerificationCodeService::REASON_INVALID,
                'attempts_left' => null,
                'message' => trans('verification.code.' . EmailVerificationCodeService::REASON_INVALID),
            ], 422);
        }

        // The code is only asked for where publishing waits on a verified
        // address. Recorded so a verification that never opened a link still
        // counts, and the publish gate's own share of verifications is visible.
        // The address is verified either way; a failed write must not turn
        // that into an error the author would retry.
        try {
            $telemetry->record(
                $user,
                (string) Str::uuid(),
                EmailVerificationEvent::VERIFICATION_SUCCEEDED,
                EmailVerificationSender::SOURCE_PUBLISH_GATE,
                metadata: ['method' => 'code'],
            );
        } catch (Throwable $exception) {
            report($exception);
        }

        return response()->json([
            'status' => trans('verification.verified'),
            'email_verified_at' => $user->fresh()->email_verified_at,
        ]);
    }

    private function hasValidSignature(Request $request): bool
    {
        return URL::hasValidSignature($request)
            || URL::hasValidSignature($request, false);
    }
}
