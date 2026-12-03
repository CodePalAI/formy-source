<?php

namespace App\Http\Controllers\Messaging;

use App\Http\Controllers\Controller;
use App\Jobs\Messaging\ProcessMetaWebhook;
use App\Models\Messaging\MessagingDeliveryEvent;
use App\Services\Messaging\DeliveryLedger;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Aws\Sqs\Exception\SqsException;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use JsonException;
use LogicException;
use Predis\PredisException;
use RedisException;

class MetaWebhookController extends Controller
{
    public const MAX_BODY_BYTES = 1048576;

    private const OPT_OUT_KEYWORDS = [
        'STOP', 'UNSUBSCRIBE', 'QUIT', 'CANCEL', 'END', 'הסר', 'הסרה', 'הפסק',
    ];

    /**
     * Is the Meta WhatsApp integration set up here at all?
     *
     * The webhook routes are public and unauthenticated, so an install that
     * has never configured Meta still answers scanners and stale Meta
     * subscriptions on this URL. Treating each of those as an application
     * error made inbound traffic — which anyone can generate — the trigger for
     * our own alerting, for a deployment where "not configured" is the
     * operator's deliberate state rather than a defect.
     *
     * Any one credential present means somebody is mid-setup: that is a real
     * misconfiguration and still reports as an error, because a half-wired
     * webhook fails silently and someone is waiting on it.
     */
    private function metaConfigured(): bool
    {
        foreach (['app_secret', 'verify_token', 'waba_id', 'phone_number_id', 'access_token'] as $key) {
            $value = config('messaging.meta.'.$key);
            if (is_string($value) && trim($value) !== '') {
                return true;
            }
        }

        return false;
    }

    public function verify(Request $request): Response
    {
        $token = config('messaging.meta.verify_token');
        if (! is_string($token) || trim($token) === '') {
            return $this->unconfigured('verify', ['verify_token']);
        }

        // Read the original query: TrimStrings must not make a wrong token
        // equal to the configured one. PHP converts Meta's dotted keys to "_".
        parse_str((string) $request->server('QUERY_STRING', ''), $query);
        $mode = $query['hub_mode'] ?? null;
        $providedToken = $query['hub_verify_token'] ?? null;
        $challenge = $query['hub_challenge'] ?? null;
        if ($mode !== 'subscribe' || ! is_string($providedToken)
            || ! hash_equals($token, $providedToken)
            || ! is_string($challenge) || $challenge === '' || strlen($challenge) > 4096) {
            return $this->reject('verification_failed', 403, 'verify');
        }

        return response($challenge, 200, ['Content-Type' => 'text/plain; charset=UTF-8']);
    }

    public function receive(Request $request): Response
    {
        $secret = config('messaging.meta.app_secret');
        $wabaId = DeliveryLedger::metaId(config('messaging.meta.waba_id'));
        $senderId = DeliveryLedger::metaId(config('messaging.meta.phone_number_id'));
        $key = config('app.key');
        $missing = [];
        if (! is_string($secret) || trim($secret) === '') {
            $missing[] = 'app_secret';
        }
        if ($wabaId === null) {
            $missing[] = 'waba_id';
        }
        if ($senderId === null) {
            $missing[] = 'phone_number_id';
        }
        if (! is_string($key) || trim($key) === '') {
            $missing[] = 'app_key';
        }
        if ($missing !== []) {
            return $this->unconfigured('receive', $missing);
        }

        $raw = $request->getContent();
        if (strlen($raw) > self::MAX_BODY_BYTES) {
            return $this->reject('body_too_large', 413);
        }

        $signature = $request->header('X-Hub-Signature-256');
        if (! is_string($signature) || $signature === '') {
            return $this->reject('signature_missing', 403);
        }
        if (! preg_match('/\Asha256=([a-fA-F0-9]{64})\z/', $signature, $matches)) {
            return $this->reject('signature_invalid', 403);
        }
        if (! hash_equals(hash_hmac('sha256', $raw, $secret), strtolower($matches[1]))) {
            return $this->reject('signature_mismatch', 403);
        }

        try {
            $payload = json_decode($raw, true, 64, JSON_THROW_ON_ERROR | JSON_BIGINT_AS_STRING);
        } catch (JsonException) {
            return $this->reject('invalid_json', 400);
        }
        if (! is_array($payload)) {
            return $this->reject('invalid_payload', 400);
        }
        if (($payload['object'] ?? null) !== 'whatsapp_business_account') {
            return $this->acknowledge();
        }

        $statuses = [];
        $optOuts = [];
        $identities = [];
        try {
            foreach ($this->items($payload['entry'] ?? null) as $entry) {
                if (DeliveryLedger::metaId($entry['id'] ?? null) !== $wabaId) {
                    continue;
                }
                foreach ($this->items($entry['changes'] ?? null) as $change) {
                    $value = $change['value'] ?? null;
                    if (($change['field'] ?? null) !== 'messages' || ! is_array($value)) {
                        continue;
                    }
                    $metadata = $value['metadata'] ?? null;
                    if (! is_array($metadata)
                        || DeliveryLedger::metaId($metadata['phone_number_id'] ?? null) !== $senderId) {
                        continue;
                    }

                    $identities += $this->identities($value);
                    $senderUserHash = $this->soleContactUserHash($value);

                    foreach ($this->items($value['statuses'] ?? null) as $status) {
                        $normalized = $this->normalizeStatus($status, $wabaId, $senderId);
                        if ($normalized !== null) {
                            $statuses[] = $normalized;
                        }
                    }
                    foreach ($this->items($value['messages'] ?? null) as $message) {
                        $normalized = $this->normalizeOptOut($message, $wabaId, $senderId, $senderUserHash);
                        if ($normalized !== null) {
                            $optOuts[] = $normalized;
                        }
                    }
                }
            }
        } catch (LogicException) {
            return $this->unconfigured('receive', ['recipient_fingerprint']);
        }

        if ($statuses !== [] || $optOuts !== [] || $identities !== []) {
            try {
                Bus::dispatch(new ProcessMetaWebhook($statuses, $optOuts, array_values($identities)));
            } catch (QueryException|RedisException|PredisException|SqsException) {
                // Returning 503 lets Meta retry; do not log an exception that
                // could carry the original HTTP request or queue credentials.
                Log::error('messaging.meta.webhook.queue_unavailable', ['operation' => 'receive']);

                return response('Webhook temporarily unavailable.', 503);
            }
        }

        return $this->acknowledge();
    }

    /**
     * A status names its recipient by phone. Without one it may name them by
     * business-scoped user ID alone; the job then attributes it to the phone
     * that ID was last seen with.
     *
     * @return array<string, mixed>|null
     */
    private function normalizeStatus(array $status, string $wabaId, string $senderId): ?array
    {
        $transition = $status['status'] ?? null;
        $messageId = DeliveryLedger::messageId($status['id'] ?? null);
        $timestamp = DeliveryLedger::timestamp($status['timestamp'] ?? null);
        $recipient = $this->recipient($status['recipient_id'] ?? null);
        $userHash = $recipient === null ? $this->userIdHash($status['recipient_user_id'] ?? null) : null;
        $correlation = $status['biz_opaque_callback_data'] ?? null;
        if (! in_array($transition, MessagingDeliveryEvent::META_STATUSES, true)
            || $messageId === null || $timestamp === null || ($recipient === null && $userHash === null)
            || ($correlation !== null && (! is_string($correlation) || ! Str::isUuid($correlation)))) {
            return null;
        }

        $errorCode = null;
        foreach ($this->items($status['errors'] ?? null) as $error) {
            $errorCode = DeliveryLedger::metaErrorCode($error['code'] ?? null);
            if ($errorCode !== null) {
                break;
            }
        }

        $normalized = [
            'waba_id' => $wabaId,
            'sender_phone_number_id' => $senderId,
            'provider_message_id' => $messageId,
            'recipient_hash' => $recipient === null ? null : RecipientConsent::fingerprint($recipient),
            'correlation_uuid' => $correlation === null ? null : strtolower($correlation),
            'status' => $transition,
            'occurred_at' => $timestamp,
            'error_code' => $errorCode,
        ];

        return $userHash === null ? $normalized : $normalized + ['user_hash' => $userHash];
    }

    /**
     * An opt-out names its sender by phone in `from`. A user with a WhatsApp
     * username who has not exchanged a message with us for 30 days is named
     * only by business-scoped user ID, in `from_user_id` or on the contact
     * card; the job applies that to the phone the ID was last seen with.
     *
     * @return array<string, mixed>|null
     */
    private function normalizeOptOut(array $message, string $wabaId, string $senderId, ?string $senderUserHash): ?array
    {
        $text = $message['text'] ?? null;
        if (($message['type'] ?? null) !== 'text' || ! is_array($text)
            || ! is_string($text['body'] ?? null)
            || ! in_array(mb_strtoupper(trim($text['body']), 'UTF-8'), self::OPT_OUT_KEYWORDS, true)) {
            return null;
        }

        $recipient = $this->recipient($message['from'] ?? null);
        $userHash = $recipient === null
            ? ($this->userIdHash($message['from_user_id'] ?? null) ?? $senderUserHash)
            : null;
        $timestamp = DeliveryLedger::timestamp($message['timestamp'] ?? null);
        if (($recipient === null && $userHash === null) || $timestamp === null) {
            return null;
        }

        $normalized = [
            'waba_id' => $wabaId,
            'sender_phone_number_id' => $senderId,
            'recipient_hash' => $recipient === null ? null : RecipientConsent::fingerprint($recipient),
            'occurred_at' => $timestamp,
            'opt_out' => true,
        ];

        return $userHash === null ? $normalized : $normalized + ['user_hash' => $userHash];
    }

    /**
     * Every phone and business-scoped user ID this change gives together: a
     * status's recipient, a message's sender, a contact card. Keyed hashes
     * only, first pair per user ID.
     *
     * @return array<string, array{user_hash: string, recipient_hash: string}>
     */
    private function identities(array $value): array
    {
        $pairs = [];
        $observe = function (mixed $phone, mixed $userId) use (&$pairs): void {
            $recipient = $this->recipient($phone);
            $userHash = $this->userIdHash($userId);
            if ($recipient !== null && $userHash !== null) {
                $pairs[$userHash] ??= ['user_hash' => $userHash, 'recipient_hash' => RecipientConsent::fingerprint($recipient)];
            }
        };

        foreach ($this->items($value['statuses'] ?? null) as $status) {
            $observe($status['recipient_id'] ?? null, $status['recipient_user_id'] ?? null);
        }
        foreach ($this->items($value['messages'] ?? null) as $message) {
            $observe($message['from'] ?? null, $message['from_user_id'] ?? null);
        }
        foreach ($this->items($value['contacts'] ?? null) as $contact) {
            $observe($contact['wa_id'] ?? null, $contact['user_id'] ?? null);
        }

        return $pairs;
    }

    /**
     * The user ID on the one contact card of an inbound change, which names
     * its sender. A change with statuses has its recipients' cards instead.
     */
    private function soleContactUserHash(array $value): ?string
    {
        $contacts = $this->items($value['contacts'] ?? null);
        if (count($contacts) !== 1 || $this->items($value['statuses'] ?? null) !== []) {
            return null;
        }

        return $this->userIdHash($contacts[0]['user_id'] ?? null);
    }

    /**
     * A business-scoped user ID as Meta documents it: an ISO 3166 alpha-2
     * country code, a period, then up to 128 letters and digits. A parent ID
     * (`US.ENT.…`), which Formy is not enrolled for, does not match.
     */
    private function userIdHash(mixed $value): ?string
    {
        if (! is_string($value) || ! preg_match('/\A[A-Za-z]{2}\.[A-Za-z0-9]{1,128}\z/', $value)) {
            return null;
        }

        return RecipientConsent::userIdFingerprint($value);
    }

    private function recipient(mixed $value): ?PhoneNumber
    {
        if (! is_string($value) || ! preg_match('/\A\+?[1-9][0-9]{6,14}\z/', $value)) {
            return null;
        }

        return PhoneNumber::parse('+'.ltrim($value, '+'));
    }

    /** @return list<array<string, mixed>> */
    private function items(mixed $value): array
    {
        return is_array($value) && array_is_list($value)
            ? array_values(array_filter($value, 'is_array')) : [];
    }

    private function acknowledge(): Response
    {
        return response('EVENT_RECEIVED', 200, ['Content-Type' => 'text/plain; charset=UTF-8']);
    }

    private function reject(string $reason, int $status, string $operation = 'receive'): Response
    {
        Log::warning('messaging.meta.webhook.rejected', ['operation' => $operation, 'reason' => $reason]);

        return response('Webhook request rejected.', $status);
    }

    /** @param list<string> $missing */
    private function unconfigured(string $operation, array $missing): Response
    {
        // Nothing about Meta is set here, so this endpoint is not a service
        // this install offers. Say so with a 404 and keep it out of error
        // reporting: an unauthenticated URL anyone on the internet can call
        // must not be able to raise our alerts on demand.
        if (! $this->metaConfigured()) {
            Log::debug('messaging.meta.webhook.disabled', ['operation' => $operation]);

            return response('Not found.', 404);
        }

        Log::error('messaging.meta.webhook.unconfigured', ['operation' => $operation, 'missing' => $missing]);

        return response('Webhook is not configured.', 503);
    }
}
