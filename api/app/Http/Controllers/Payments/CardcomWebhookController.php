<?php

namespace App\Http\Controllers\Payments;

use App\Http\Controllers\Controller;
use App\Jobs\Payments\VerifyPaymentAttemptJob;
use App\Models\Payments\PaymentAttempt;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\IpUtils;
use Throwable;

/**
 * Cardcom calls this when something happened on a payment page.
 *
 * Cardcom does not sign its webhooks, so the call is only a nudge: its body
 * is never trusted or stored, and the attempt it names (by the secret in the
 * address, one per page) is checked by asking Cardcom directly. Every caller
 * gets the same "OK", known address or not, so the endpoint tells a prober
 * nothing.
 */
class CardcomWebhookController extends Controller
{
    public function __invoke(Request $request, string $webhookToken): Response
    {
        $attempt = PaymentAttempt::query()
            ->where('webhook_token_hash', PaymentAttempt::hashToken($webhookToken))
            ->where('provider', 'cardcom')
            ->first();

        if ($attempt !== null) {
            PaymentAttempt::query()->whereKey($attempt->id)->update([
                'webhook_received_at' => now(),
                'webhook_count' => DB::raw('webhook_count + 1'),
            ]);

            $sessionId = $request->input('LowProfileId', $request->input('lowprofilecode'));
            $sessionMatches = !is_string($sessionId)
                || strtolower($sessionId) === strtolower((string) $attempt->provider_session_id);

            Log::info('payments.webhook_received', [
                'attempt' => $attempt->public_id,
                'ip' => $request->ip(),
                'published_source' => IpUtils::checkIp((string) $request->ip(), (array) config('payments.cardcom.webhook_ip_ranges', [])),
                'session_matches' => $sessionMatches,
            ]);

            if (!$attempt->isFinal()) {
                try {
                    VerifyPaymentAttemptJob::dispatch($attempt->id);
                } catch (Throwable $e) {
                    // On a synchronous queue the check runs right here. Its
                    // failure is ours to report; the reconcile sweep retries.
                    report($e);
                }
            }
        }

        return response('OK', 200)->header('Content-Type', 'text/plain');
    }
}
