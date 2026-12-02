<?php

namespace App\Service\Plans;

use App\Exceptions\PlanLimitException;
use Illuminate\Http\JsonResponse;

/**
 * What a respondent is told when the owner's plan refuses what they sent.
 *
 * The owner's own requests carry the full plan-limit payload, because the
 * upgrade dialog needs it. A respondent is not the owner: the allowance, the
 * usage and the plan that would lift it are not theirs to see. They learn that
 * this form cannot take it right now, in words that never mention a plan.
 *
 * `type` and `code` stay, with the same 403, so the public form still
 * recognises a plan refusal (and never offers its upgrade dialog) and the
 * refusals keep counting as they did.
 */
final class RespondentPlanRefusal
{
    /** Refused when the form is sent, so it was not sent. */
    public const SUBMIT = 'submit';

    /** Refused while a file is being uploaded, before anything is sent. */
    public const UPLOAD = 'upload';

    public static function response(PlanLimitException $refusal, string $moment = self::SUBMIT): JsonResponse
    {
        return response()->json(self::payload($refusal, $moment), 403);
    }

    /**
     * @return array{type: string, code: string, message: string}
     */
    public static function payload(PlanLimitException $refusal, string $moment = self::SUBMIT): array
    {
        return [
            'type' => 'plan_limit',
            'code' => $refusal->limitCode,
            'message' => trans(self::messageKey($refusal->limitCode, $moment)),
        ];
    }

    private static function messageKey(string $code, string $moment): string
    {
        return match (true) {
            $code === 'signed_submissions' => 'messages.public_form.signing_unavailable',
            $code === 'workspace_storage' && $moment === self::UPLOAD => 'messages.public_form.upload_unavailable',
            $code === 'workspace_storage' => 'messages.public_form.storage_unavailable',
            default => 'messages.public_form.unavailable',
        };
    }
}
