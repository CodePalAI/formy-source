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
 * Twilio Programmable Messaging — SMS and WhatsApp from one account.
 *
 * Uses the REST API through Laravel's HTTP client rather than the Twilio SDK.
 * The SDK would add a dependency and its own HTTP stack for two endpoints we
 * call, and it throws typed exceptions that would have to be translated back
 * into MessageResult anyway. Http::fake() also makes this fully testable
 * without a network or a sandbox account.
 */
final class TwilioProvider implements MessagingProvider
{
    private const ENDPOINT = 'https://api.twilio.com/2010-04-01/Accounts/%s/Messages.json';

    /**
     * Twilio error codes that will fail identically no matter how many times
     * we retry: the number is not a phone, cannot receive on this channel, or
     * the recipient has blocked us. Everything else — throttling, provider
     * outages, timeouts — is worth another attempt.
     *
     * @see https://www.twilio.com/docs/api/errors
     */
    private const PERMANENT_ERROR_CODES = [
        21211, // invalid 'To' number
        21212, // invalid 'From' number
        21214, // 'To' is not a valid mobile number
        21408, // permission to send to this region not enabled
        21606, // 'From' not SMS-capable
        21610, // recipient unsubscribed (STOP)
        21612, // unreachable on this route
        21614, // 'To' is not SMS-capable
        63003, // WhatsApp channel could not find the recipient
        63016, // freeform message outside the 24h window, no template
        63024, // invalid WhatsApp sender
    ];

    public function send(OutboundMessage $message): MessageResult
    {
        $config = $this->config();
        $nativeReminder = SigningReminderDiagnostics::isNativePhone($message);

        if (! $this->supports($message->channel)) {
            return MessageResult::unavailable(
                $this->name(),
                sprintf('Twilio is not configured for the %s channel.', $message->channel)
            );
        }

        $payload = $this->payloadFor($message, $config);

        try {
            $response = Http::asForm()
                ->withBasicAuth((string) $config['account_sid'], (string) $config['auth_token'])
                ->timeout(max(1, (int) $config['timeout_seconds']))
                ->post(sprintf(self::ENDPOINT, $config['account_sid']), $payload);
        } catch (ConnectionException $e) {
            // A network failure is emphatically retryable: the message may
            // even have been accepted. Reporting it as permanent would
            // downgrade this recipient to email forever after one blip.
            $detail = $nativeReminder ? 'Twilio connection outcome is unknown.' : $e->getMessage();
            Log::warning('messaging.twilio.connection_failed', [
                'channel' => $message->channel,
                'to' => $message->to->masked(),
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
            $id = $response->json('sid');

            return MessageResult::sent($this->name(), $id)
                ->observeProviderResponse($response->status(), is_string($id));
        }

        $code = $response->json('code');
        $safeCode = $nativeReminder ? SigningReminderDiagnostics::twilioCode($code) : $code;
        $detail = $nativeReminder
            ? 'Twilio rejected the reminder request.'
            : (string) ($response->json('message') ?? $response->body());

        Log::warning('messaging.twilio.rejected', [
            'channel' => $message->channel,
            'to' => $message->to->masked(),
            'status' => $response->status(),
            'code' => $safeCode,
            'message' => $detail,
        ]);

        return MessageResult::failed(
            provider: $this->name(),
            errorCode: $nativeReminder ? $safeCode : ($code === null ? (string) $response->status() : (string) $code),
            errorMessage: $detail,
            retryable: $this->isRetryable($response->status(), $code),
        )->observeProviderResponse($response->status(), false);
    }

    public function supports(string $channel): bool
    {
        $config = $this->config();

        if (blank($config['account_sid']) || blank($config['auth_token'])) {
            return false;
        }

        return match ($channel) {
            OutboundMessage::CHANNEL_SMS => filled($config['sms_from']),
            OutboundMessage::CHANNEL_WHATSAPP => filled($config['whatsapp_from']),
            default => false,
        };
    }

    public function name(): string
    {
        return 'twilio';
    }

    /**
     * @param  array<string,mixed> $config
     * @return array<string,mixed>
     */
    private function payloadFor(OutboundMessage $message, array $config): array
    {
        $isWhatsApp = $message->channel === OutboundMessage::CHANNEL_WHATSAPP;

        $payload = [
            'To' => $isWhatsApp ? 'whatsapp:' . $message->to->e164 : $message->to->e164,
            'From' => $isWhatsApp
                ? 'whatsapp:' . $this->stripWhatsAppPrefix((string) $config['whatsapp_from'])
                : (string) $config['sms_from'],
            'Body' => $message->body,
        ];

        // Business-initiated WhatsApp needs an approved template. Twilio will
        // reject freeform with 63016, so send the template when we have one
        // and let Body serve as the fallback the API still requires.
        $templateSid = $message->templateSid ?: ($config['whatsapp_template_sid'] ?? null);

        if ($isWhatsApp && filled($templateSid)) {
            $payload['ContentSid'] = $templateSid;

            if ($message->templateVariables !== []) {
                // Not JSON_THROW_ON_ERROR: the variables carry a form title and
                // a recipient name, both user-controlled, and invalid UTF-8 in
                // either would otherwise throw from inside a send. Dropping the
                // template variables degrades the message; throwing would
                // abort an invitation whose email has already gone out.
                $encoded = json_encode($message->templateVariables, JSON_UNESCAPED_UNICODE);

                if ($encoded === false) {
                    Log::warning('messaging.twilio.template_encode_failed', [
                        'to' => $message->to->masked(),
                        'error' => json_last_error_msg(),
                    ]);
                } else {
                    $payload['ContentVariables'] = $encoded;
                }
            }
        }

        if (filled($config['status_callback_url'])) {
            $payload['StatusCallback'] = (string) $config['status_callback_url'];
        }

        return $payload;
    }

    /**
     * Tolerate a whatsapp_from that already carries the prefix.
     *
     * Configuring "whatsapp:+972..." is the single most common Twilio setup
     * mistake, and the resulting "whatsapp:whatsapp:+972..." fails with an
     * error that does not mention the duplication.
     */
    private function stripWhatsAppPrefix(string $number): string
    {
        return str_starts_with($number, 'whatsapp:')
            ? substr($number, strlen('whatsapp:'))
            : $number;
    }

    private function isRetryable(int $status, mixed $code): bool
    {
        if ($code !== null && in_array((int) $code, self::PERMANENT_ERROR_CODES, true)) {
            return false;
        }

        // 429 and 5xx are transient by definition. Other 4xx are our fault
        // (bad credentials, malformed request) and will not fix themselves.
        return $status === 429 || $status >= 500;
    }

    /** @return array<string,mixed> */
    private function config(): array
    {
        return array_merge([
            'account_sid' => null,
            'auth_token' => null,
            'sms_from' => null,
            'whatsapp_from' => null,
            'whatsapp_template_sid' => null,
            'status_callback_url' => null,
            'timeout_seconds' => 10,
        ], (array) config('messaging.twilio', []));
    }
}
