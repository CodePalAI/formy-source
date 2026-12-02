<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Requests\GuestAiGenerateRequest;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\Guest\GuestAiCapabilities;
use App\Service\AI\Guest\GuestAiClaims;
use App\Service\AI\Guest\GuestAiConversions;
use App\Service\AI\Guest\GuestAiIdentity;
use App\Service\AI\Guest\GuestAiLimits;
use App\Service\AI\Guest\GuestAiRefusal;
use App\Service\AI\GuestAiAvailability;
use App\Service\Forms\CaptchaConfig;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The converter that turns a PDF or a photo into a form without an account.
 *
 * Its own routes, outside the authoring group: a guest uploads one document
 * and gets back a capability - the one thing that reads the result - and then
 * a read-only preview. There is nothing here to save, publish, integrate or
 * sign with; that takes an account, and the result moves into one when the
 * guest signs up or logs in.
 */
class GuestAiFormController extends Controller
{
    /**
     * Whether the converter is open, and the limits it applies, for the widget
     * to check live: the page around it is cached for an hour.
     */
    public function status(GuestAiLimits $limits): JsonResponse
    {
        $status = GuestAiAvailability::status();

        return response()->json([
            'enabled' => $status['enabled'],
            'reason' => $status['reason'],
            'limits' => [
                'files' => 1,
                'accepted_types' => GuestAiGenerateRequest::acceptedMimeTypes(),
                'max_bytes' => max(1, (int) config('formy.guest_ai.max_kilobytes', 5120)) * 1024,
                'max_pages' => max(1, (int) config('formy.guest_ai.max_pages', 3)),
                'per_device_daily' => $limits->perDevice(),
            ],
            'preview_minutes' => max(1, (int) config('formy.guest_ai.preview_minutes', 30)),
            'claim_minutes' => max(1, (int) config('formy.guest_ai.claim_minutes', 60)),
            'consent_version' => (string) config('formy.guest_ai.consent_version'),
            'captcha' => [
                'provider' => 'recaptcha',
                'site_key' => $status['enabled'] ? CaptchaConfig::siteKey('recaptcha') : null,
            ],
        ])->header('Cache-Control', 'no-store');
    }

    public function generate(GuestAiGenerateRequest $request, GuestAiConversions $conversions): JsonResponse
    {
        try {
            $accepted = $conversions->accept(
                $request->file('file'),
                (string) $request->ip(),
                $request->header(GuestAiIdentity::DEVICE_HEADER),
                $request->input('g-recaptcha-response'),
                (string) $request->input('consent_version'),
            );
        } catch (GuestAiRefusal $refusal) {
            return $this->refused($refusal->reason, $refusal->getMessage(), $refusal->status);
        }

        return response()->json([
            'message' => trans('messages.guest_ai.working'),
            // Shown once. Send it back in the X-Formy-Guest-Capability header.
            'capability' => $accepted['token'],
            'expires_at' => $accepted['session']->expires_at->toIso8601String(),
            'claimable_until' => $accepted['session']->claimable_until->toIso8601String(),
        ], 201)->header('Cache-Control', 'no-store');
    }

    /**
     * The conversion a capability opens: its status, then its result, read
     * only. No completion id, prompt, file name or address is ever in it.
     */
    public function show(Request $request, GuestAiCapabilities $capabilities): JsonResponse
    {
        $session = $capabilities->find($request->header(GuestAiCapabilities::HEADER));
        $completion = $session?->completion;

        if ($session === null || $completion === null) {
            return $this->refused('unknown', trans('messages.guest_ai.unknown'), 404);
        }

        if ($session->claimed_at !== null) {
            return $this->refused('claimed', trans('messages.guest_ai.claimed'), 410);
        }

        if (! $session->previewOpen()) {
            return $this->refused('expired', trans('messages.guest_ai.expired'), 410);
        }

        $completed = $completion->status === AiFormCompletion::STATUS_COMPLETED;
        $failed = $completion->status === AiFormCompletion::STATUS_FAILED;

        return response()->json([
            'status' => $completion->status,
            'result' => $completed ? $this->result($completion) : null,
            'error_code' => $failed ? $completion->error_code : null,
            'message' => $failed ? $completion->error : null,
            'expires_at' => $session->expires_at->toIso8601String(),
            'claimable_until' => $session->claimable_until->toIso8601String(),
        ])->header('Cache-Control', 'no-store');
    }

    /**
     * Move a guest's converted form into the account that just signed up or
     * logged in. Answers like the authoring routes' completion read, so the
     * create screen opens it exactly as it opens a form it generated itself.
     */
    public function claim(Request $request, GuestAiClaims $claims): JsonResponse
    {
        // Pausing stops new conversions, not claims of finished ones; only the
        // code gate itself closes this.
        if (! GuestAiAvailability::productReady()) {
            abort(404);
        }

        try {
            $claimed = $claims->claim($request->user(), $request->header(GuestAiCapabilities::HEADER));
        } catch (GuestAiRefusal $refusal) {
            return $this->refused($refusal->reason, $refusal->getMessage(), $refusal->status);
        }

        return response()->json([
            'message' => trans('messages.ai_form.ready'),
            'ai_form_completion_id' => $claimed['completion']->id,
            'structure' => $claimed['structure'],
        ])->header('Cache-Control', 'no-store');
    }

    private function result(AiFormCompletion $completion): ?array
    {
        $result = $completion->result;

        if (is_string($result)) {
            $result = json_decode($result, true);
        }

        return is_array($result) ? $result : null;
    }

    private function refused(string $reason, string $message, int $status): JsonResponse
    {
        return response()->json(['message' => $message, 'reason' => $reason], $status)
            ->header('Cache-Control', 'no-store');
    }
}
