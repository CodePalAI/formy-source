<?php

namespace App\Http\Controllers\Morning;

use App\Http\Controllers\Controller;
use App\Service\Morning\Partner\MorningPartnerCallbackHandler;
use App\Service\Morning\MorningTelemetry;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

/**
 * Where Morning delivers an approved connection.
 *
 * Public by necessity — Morning calls it, nobody is signed in — and therefore
 * stateless, throttled, and silent: the body carries a live API key, so it is
 * read once as raw bytes for the signature check and never logged, echoed or
 * reported. The answer body says only whether it was accepted.
 *
 * Status codes are chosen for Morning's retry behaviour, which is not
 * documented: 2xx whenever retrying cannot help (stored, replayed, or
 * deliberately dropped), 5xx when a later retry could succeed.
 */
class MorningPartnerCallbackController extends Controller
{
    public function __invoke(Request $request, string $token, MorningPartnerCallbackHandler $handler): JsonResponse
    {
        $raw = $request->getContent();

        if (strlen($raw) > (int) config('morning.partner.callback_max_bytes', 16384)) {
            $this->rejected('body_too_large');

            return $this->answer(413);
        }

        // JSON, or no declared type at all. Anything else (a form post, a
        // multipart upload) is not something Morning sends.
        $type = (string) $request->headers->get('Content-Type', '');
        if ($type !== '' && !$request->isJson()) {
            $this->rejected('unsupported_media_type');

            return $this->answer(415);
        }

        try {
            $result = $handler->handle(
                $token,
                $raw,
                $request->header('X-Data-Signature'),
            );
        } catch (Throwable $e) {
            // The class only: a message or trace could quote the request.
            app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_CALLBACK_FAILED, [
                'stage' => 'settle',
                'exception' => get_class($e),
            ]);

            return $this->answer(500);
        }

        if ($result->hasFollowUp()) {
            try {
                $handler->afterCommit($result);
            } catch (Throwable $e) {
                // What failed is queueing the follow-up: the key's check, the
                // security email, or asking Morning to remove a key Formy
                // dropped. A retry settles the same way and queues it again.
                app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_CALLBACK_FAILED, [
                    'stage' => 'follow_up',
                    'exception' => get_class($e),
                    'reason' => $result->reason,
                ]);

                return $this->answer(503);
            }
        }

        return $this->answer($result->status);
    }

    private function rejected(string $reason): void
    {
        app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_CALLBACK_REJECTED, ['reason' => $reason]);
    }

    private function answer(int $status): JsonResponse
    {
        return response()->json(['ok' => $status >= 200 && $status < 300], $status);
    }
}
