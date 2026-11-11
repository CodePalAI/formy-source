<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Services\Signature\SignerIdentityVerifier;
use App\Services\Signature\SignerVerificationException;
use Illuminate\Http\Request;

/**
 * Public endpoints for signer identity verification (email OTP).
 *
 * Flow: the signer enters their email -> {@see self::requestCode()} emails a
 * one-time code -> {@see self::confirmCode()} validates it and returns a
 * short-lived identity token the form submission carries. The store job trusts
 * that token (not the client) before recording the verified identity into the
 * secure-signature evidence bundle.
 *
 * Both endpoints sit behind the `protected-form` middleware (so a
 * password-protected form still gates them) and a per-IP throttle.
 */
class SignerVerificationController extends Controller
{
    public function __construct(private readonly SignerIdentityVerifier $verifier)
    {
    }

    public function requestCode(Request $request, Form $form)
    {
        $data = $request->validate([
            'email' => ['required', 'email', 'max:255'],
        ]);

        try {
            $result = $this->verifier->requestCode($form, $data['email']);
        } catch (SignerVerificationException $e) {
            return $this->verificationError($e);
        }

        return $this->success([
            'message' => trans('messages.signer_verification.code_sent'),
            'expires_in' => $result['expires_in'],
        ]);
    }

    public function confirmCode(Request $request, Form $form)
    {
        $data = $request->validate([
            'email' => ['required', 'email', 'max:255'],
            'code' => ['required', 'string', 'max:12'],
        ]);

        try {
            $result = $this->verifier->confirmCode($form, $data['email'], $data['code']);
        } catch (SignerVerificationException $e) {
            return $this->verificationError($e);
        }

        return $this->success([
            'message' => trans('messages.signer_verification.verified'),
            'identity_token' => $result['token'],
            'email' => $result['email'],
        ]);
    }

    private function verificationError(SignerVerificationException $e)
    {
        $status = in_array($e->reason, [
            SignerVerificationException::REASON_COOLDOWN,
            SignerVerificationException::REASON_TOO_MANY_ATTEMPTS,
        ], true) ? 429 : 422;

        $payload = [
            'reason' => $e->reason,
            'message' => trans('messages.signer_verification.' . $e->reason),
        ];
        if ($e->retryAfter !== null) {
            $payload['retry_after'] = $e->retryAfter;
        }

        return $this->error($payload, $status);
    }
}
