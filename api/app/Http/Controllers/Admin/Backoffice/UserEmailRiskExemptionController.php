<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Integrations\EmailRiskExemption;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

/**
 * Lets a reviewed new account email outside recipients before its three days
 * are up, or takes that back (EmailRiskExemption). Admin-only, and every
 * toggle, refused or done, is in the audit log with who, when and why.
 */
class UserEmailRiskExemptionController extends Controller
{
    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function update(Request $request, User $user): JsonResponse
    {
        $data = $request->validate([
            'exempt' => ['required', 'boolean'],
            'reason' => ['nullable', 'required_if:exempt,true,1', 'string', 'max:500'],
        ]);
        $exempt = (bool) $data['exempt'];
        $reason = isset($data['reason']) && trim((string) $data['reason']) !== '' ? trim((string) $data['reason']) : null;

        try {
            EmailRiskExemption::set($user, $exempt, $request->user(), $exempt ? $reason : null);
        } catch (Throwable $exception) {
            AdminAuditLogger::logFailure(
                'user.email_risk_exemption',
                targetType: $user,
                summary: $exempt ? 'Email limit exemption could not be granted' : 'Email limit exemption could not be removed',
                meta: ['exempt' => $exempt, 'reason' => $reason, 'error' => mb_substr($exception->getMessage(), 0, 300)],
            );

            throw $exception;
        }

        AdminAuditLogger::log(
            'user.email_risk_exemption',
            targetType: $user,
            summary: $exempt ? 'New-account email limit lifted' : 'New-account email limit restored',
            meta: ['exempt' => $exempt, 'reason' => $reason],
        );

        return response()->json(['data' => [
            'user_id' => $user->id,
            'email_risk_exempt' => EmailRiskExemption::forUser($user->refresh()),
            'email_risk_window_ends_at' => EmailRiskExemption::windowEndsAt($user)?->toIso8601String(),
        ]]);
    }
}
