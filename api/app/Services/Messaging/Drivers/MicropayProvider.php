<?php

namespace App\Services\Messaging\Drivers;

use App\Services\Messaging\Contracts\MessagingProvider;
use App\Services\Messaging\MessageResult;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

final class MicropayProvider implements MessagingProvider
{
    private const ENDPOINT = 'https://www.micropay.co.il/extApi/scheduleSms.php';

    public function send(OutboundMessage $message): MessageResult
    {
        if (! $this->supports($message->channel)) {
            return MessageResult::unavailable($this->name(), 'Micropay SMS is not configured and approved.');
        }

        if (! $message->to->smsCapable) {
            return MessageResult::failed($this->name(), 'phone_not_sms_capable', 'This number cannot receive SMS.');
        }

        if (! mb_check_encoding($message->body, 'UTF-8')
            || preg_match('/\S/u', $message->body) !== 1
            || mb_strlen($message->body, 'UTF-8') > 1000) {
            return MessageResult::failed($this->name(), 'invalid_body', 'SMS must contain between 1 and 1000 valid UTF-8 characters.');
        }

        $config = $this->config();
        $timeout = max(1, min(30, (int) $config['timeout_seconds']));

        if ($message->expiresAt !== null && $message->expiresAt <= now()) {
            return MessageResult::failed($this->name(), 'message_expired', 'The message expired before sending.');
        }

        try {
            $response = Http::asJson()
                ->acceptJson()
                ->connectTimeout(min(5, $timeout))
                ->timeout($timeout)
                ->withOptions(['allow_redirects' => false])
                ->post(self::ENDPOINT, [
                    'token' => $config['api_token'],
                    'from' => $this->sender($config['sender']),
                    'msg' => $message->body,
                    'list' => $this->digits($message->to),
                ]);
        } catch (ConnectionException) {
            return $this->unknown('connection_failed');
        }

        $status = $response->status();

        // A gateway failure can arrive after a billable campaign was created.
        if ($status >= 500 || $status === 408) {
            return $this->unknown((string) $status, $status);
        }

        if (! $response->successful()) {
            return $this->rejected((string) $status, $status, $status === 429);
        }

        $providerStatus = $response->json('status');

        if (in_array($providerStatus, [0, '0'], true)) {
            return $this->rejected('provider_rejected', $status);
        }

        if (! in_array($providerStatus, [1, '1'], true)) {
            return $this->unknown('invalid_response', $status);
        }

        $messageCode = $response->json('message');
        if ($messageCode === 'NOT_ENOUGH_CREDIT') {
            return $this->rejected('insufficient_credit', $status);
        }
        if ($messageCode !== 'OK') {
            return $this->unknown('invalid_response', $status);
        }

        $id = $response->json('data.taskId');

        if ((! is_string($id) && ! is_int($id)) || preg_match('/\A[1-9][0-9]{0,29}\z/', (string) $id) !== 1) {
            return $this->unknown('missing_task_id', $status);
        }

        return MessageResult::accepted($this->name(), (string) $id);
    }

    public function supports(string $channel): bool
    {
        if ($channel !== OutboundMessage::CHANNEL_SMS
            || config('messaging.channels.sms.enabled', false) !== true) {
            return false;
        }

        $config = $this->config();

        return is_string($config['api_token'])
            && trim($config['api_token']) !== ''
            && mb_check_encoding($config['api_token'], 'UTF-8')
            && $config['sender_approved'] === true
            && $this->sender($config['sender']) !== null;
    }

    public function name(): string
    {
        return 'micropay';
    }

    private function sender(mixed $sender): ?string
    {
        if (! is_string($sender) || $sender === '' || trim($sender) !== $sender) {
            return null;
        }

        if (preg_match('/\A\+?[0-9][0-9 ()-]*\z/', $sender) === 1) {
            $phone = PhoneNumber::parse($sender, 'IL');

            return $phone === null ? null : $this->digits($phone);
        }

        if (preg_match('/\A[A-Za-z0-9 +*]{2,11}\z/', $sender) !== 1
            || preg_match('/[A-Za-z0-9]/', $sender) !== 1) {
            return null;
        }

        return $sender;
    }

    private function digits(PhoneNumber $phone): string
    {
        return str_starts_with($phone->e164, '+972')
            ? '0'.substr($phone->e164, 4)
            : ltrim($phone->e164, '+');
    }

    private function unknown(string $errorCode, ?int $status = null): MessageResult
    {
        Log::warning('messaging.micropay.unknown', array_filter([
            'status' => $status,
            'error_code' => $errorCode,
        ], static fn ($value) => $value !== null));

        return MessageResult::unknown($this->name(), $errorCode);
    }

    private function rejected(string $errorCode, int $status, bool $retryable = false): MessageResult
    {
        Log::warning('messaging.micropay.rejected', [
            'status' => $status,
            'error_code' => $errorCode,
        ]);

        return MessageResult::failed(
            $this->name(),
            $errorCode,
            'Micropay rejected the SMS request.',
            $retryable,
        );
    }

    /** @return array<string, mixed> */
    private function config(): array
    {
        return array_merge([
            'api_token' => null,
            'sender' => null,
            'sender_approved' => false,
            'timeout_seconds' => 10,
        ], (array) config('messaging.micropay', []));
    }
}
