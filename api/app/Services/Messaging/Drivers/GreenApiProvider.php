<?php

namespace App\Services\Messaging\Drivers;

use App\Services\Messaging\Contracts\MessagingProvider;
use App\Services\Messaging\MessageResult;
use App\Services\Messaging\OutboundMessage;
use App\Services\Signing\SigningReminderDiagnostics;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * GREEN-API — WhatsApp through a linked WhatsApp account.
 *
 * Chosen over Twilio for the Israeli market because it needs no Meta Business
 * verification and no approved message templates: the instance is a real
 * WhatsApp account, so freeform Hebrew text sends immediately. That is the
 * whole reason this driver exists — Twilio's WhatsApp path requires a template
 * per message shape, which is a week of approval before a signing invitation
 * can leave the building.
 *
 * The trade is the other side of the same coin. There is no template channel
 * here at all, so `templateSid` / `templateVariables` on the message are
 * ignored: the caller's rendered `body` is what is sent. And because the
 * instance is an ordinary WhatsApp account, it is subject to WhatsApp's own
 * anti-spam behaviour — the account can be limited or banned for volume that a
 * Business API sender would be allowed. The dispatcher's hourly cap is the
 * thing standing between us and that, so this driver deliberately does not
 * raise it.
 *
 * SMS is not offered. GREEN-API is WhatsApp-only, and reporting SMS as
 * supported would silently strand every SMS fallback.
 *
 * @see https://green-api.com/en/docs/api/sending/SendMessage/
 */
final class GreenApiProvider implements MessagingProvider
{
    /**
     * HTTP statuses that will fail the same way on every retry.
     *
     * 400 malformed request, 401/403 bad or unauthorized token, 404 wrong
     * method or instance, 466 the instance's correspondent/message quota is
     * spent. None of these is fixed by sending again, and retrying 466 in
     * particular burns quota we no longer have.
     *
     * @see https://green-api.com/en/docs/api/common-errors/
     */
    private const PERMANENT_STATUSES = [400, 401, 403, 404, 466];

    public function send(OutboundMessage $message): MessageResult
    {
        $config = $this->config();
        $nativeReminder = SigningReminderDiagnostics::isNativePhone($message);

        if (! $this->supports($message->channel)) {
            return MessageResult::unavailable(
                $this->name(),
                sprintf('GREEN-API is not configured for the %s channel.', $message->channel)
            );
        }

        try {
            $response = Http::asJson()
                ->timeout(max(1, (int) $config['timeout_seconds']))
                ->post($this->endpoint($config), [
                    'chatId' => $this->chatId($message),
                    'message' => $message->body,
                ]);
        } catch (ConnectionException $e) {
            // Retryable for the same reason as every other transport: the
            // message may even have been queued on their side. Marking it
            // permanent would downgrade this recipient to email after one blip.
            $detail = $nativeReminder
                ? 'GREEN-API connection outcome is unknown.'
                : $this->redact($e->getMessage(), $config);
            Log::warning('messaging.green_api.connection_failed', [
                'channel' => $message->channel,
                'to' => $message->to->masked(),
                // Deliberately not the endpoint: the API token is a path
                // segment of the URL, so logging it would put a live
                // credential in the log stream.
                'error' => $detail,
            ]);

            return MessageResult::failed(
                provider: $this->name(),
                errorCode: 'connection_failed',
                errorMessage: $detail,
                retryable: true,
            );
        }

        if ($response->successful()) {
            // A 200 with no idMessage is not a send. GREEN-API answers
            // `{"idMessage": "..."}`; anything else means the request was
            // understood but nothing was queued, and reporting that as
            // delivered is the exact failure this channel exists to avoid.
            $idMessage = $response->json('idMessage');

            if (blank($idMessage)) {
                Log::warning('messaging.green_api.missing_message_id', [
                    'to' => $message->to->masked(),
                    'status' => $response->status(),
                ]);

                return MessageResult::failed(
                    provider: $this->name(),
                    errorCode: 'missing_message_id',
                    errorMessage: 'GREEN-API accepted the request without returning an idMessage.',
                    retryable: true,
                )->observeProviderResponse($response->status(), is_string($idMessage));
            }

            return MessageResult::sent($this->name(), (string) $idMessage)
                ->observeProviderResponse($response->status(), is_string($idMessage));
        }

        $detail = $nativeReminder
            ? 'GREEN-API rejected the reminder request.'
            : $this->redact((string) $response->body(), $config);

        Log::warning('messaging.green_api.rejected', [
            'channel' => $message->channel,
            'to' => $message->to->masked(),
            'status' => $response->status(),
            'message' => $detail,
        ]);

        return MessageResult::failed(
            provider: $this->name(),
            errorCode: (string) $response->status(),
            errorMessage: $detail,
            retryable: ! in_array($response->status(), self::PERMANENT_STATUSES, true),
        )->observeProviderResponse($response->status(), false);
    }

    public function supports(string $channel): bool
    {
        if ($channel !== OutboundMessage::CHANNEL_WHATSAPP) {
            return false;
        }

        $config = $this->config();

        return filled($config['api_url'])
            && filled($config['instance_id'])
            && filled($config['api_token']);
    }

    public function name(): string
    {
        return 'green_api';
    }

    /**
     * GREEN-API addresses individual chats as `<country><number>@c.us`, with no
     * leading `+`. Groups use `@g.us`, which we never send to.
     */
    private function chatId(OutboundMessage $message): string
    {
        return ltrim($message->to->e164, '+') . '@c.us';
    }

    /** @param array<string,mixed> $config */
    private function endpoint(array $config): string
    {
        return sprintf(
            '%s/waInstance%s/sendMessage/%s',
            rtrim((string) $config['api_url'], '/'),
            $config['instance_id'],
            $config['api_token'],
        );
    }

    /**
     * Strip the API token out of anything on its way to a log or an audit row.
     *
     * The token is a path segment of every request URL, so it turns up inside
     * connection-exception messages verbatim. An audit record is long-lived and
     * widely readable; a live WhatsApp credential must not be in one.
     *
     * @param array<string,mixed> $config
     */
    private function redact(string $text, array $config): string
    {
        $token = (string) ($config['api_token'] ?? '');

        return $token === '' ? $text : str_replace($token, '[redacted]', $text);
    }

    /** @return array<string,mixed> */
    private function config(): array
    {
        return array_merge([
            'api_url' => null,
            'instance_id' => null,
            'api_token' => null,
            'timeout_seconds' => 10,
        ], (array) config('messaging.green_api', []));
    }
}
