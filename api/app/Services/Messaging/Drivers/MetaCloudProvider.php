<?php

namespace App\Services\Messaging\Drivers;

use App\Services\Messaging\Contracts\MessagingProvider;
use App\Services\Messaging\MessageResult;
use App\Services\Messaging\MetaTemplate;
use App\Services\Messaging\MetaTemplateFactory;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

final class MetaCloudProvider implements MessagingProvider
{
    public function send(OutboundMessage $message): MessageResult
    {
        $ready = $message->purpose === OutboundMessage::PURPOSE_ACCOUNT_WELCOME
            ? $message->channel === OutboundMessage::CHANNEL_WHATSAPP && $this->supportsAccountWelcome()
            : $this->supports($message->channel);

        if (! $ready) {
            return MessageResult::unavailable($this->name(), 'Meta WhatsApp is not configured and ready.');
        }

        $config = $this->config();
        $template = $message->metaTemplate;

        if (! in_array($message->purpose, [
            OutboundMessage::PURPOSE_INVITATION,
            OutboundMessage::PURPOSE_AUTHENTICATION,
            OutboundMessage::PURPOSE_ACCOUNT_WELCOME,
        ], true)) {
            return MessageResult::failed($this->name(), 'invalid_purpose', 'The WhatsApp message purpose is not supported.');
        }

        if ($template === null) {
            return MessageResult::failed($this->name(), 'template_required', 'An approved WhatsApp template is required.');
        }

        if ($template->purpose !== $message->purpose) {
            return MessageResult::failed($this->name(), 'template_purpose_mismatch', 'The WhatsApp template does not match the message purpose.');
        }

        $authentication = $message->purpose === OutboundMessage::PURPOSE_AUTHENTICATION;
        $welcome = $message->purpose === OutboundMessage::PURPOSE_ACCOUNT_WELCOME;
        $name = $config[match (true) {
            $authentication => 'authentication_template',
            $welcome => 'welcome_template',
            default => 'invitation_template',
        }];

        if (! $this->validTemplateName($name)
            || ($authentication && ! $this->authenticationReady($config))) {
            return MessageResult::unavailable($this->name(), 'The selected WhatsApp template is not configured and enabled.');
        }

        if ($template->name !== $name || $template->languageCode !== $config['template_language']) {
            return MessageResult::failed($this->name(), 'template_mismatch', 'The WhatsApp template name or language is not configured for this purpose.');
        }

        if (! ($welcome ? $this->validWelcomeComponents($template) : $this->validComponents($template, $authentication))) {
            return MessageResult::failed($this->name(), 'invalid_template_components', 'The WhatsApp template parameters do not match the required format.');
        }

        if ($authentication && $message->expiresAt === null) {
            return MessageResult::failed($this->name(), 'authentication_expiry_required', 'Authentication messages require an expiry.');
        }

        if ($message->correlationId !== null && ! Str::isUuid($message->correlationId)) {
            return MessageResult::failed($this->name(), 'invalid_correlation_id', 'The messaging correlation identifier must be a UUID.');
        }

        $payload = [
            'messaging_product' => 'whatsapp',
            'recipient_type' => 'individual',
            'to' => ltrim($message->to->e164, '+'),
            'type' => 'template',
            'template' => $template->toPayload(),
        ];

        if ($message->correlationId !== null) {
            $payload['biz_opaque_callback_data'] = $message->correlationId;
        }

        $timeout = max(1, min(30, (int) $config['timeout_seconds']));
        $now = now();

        if ($message->expiresAt !== null && $message->expiresAt <= $now) {
            return MessageResult::failed($this->name(), 'message_expired', 'The message expired before sending.');
        }

        // TTL is configured on Meta's template, not on /messages. This admission
        // margin is not a handset deadline; application expiry remains authoritative.
        if ($authentication && $message->expiresAt < $now->addSeconds((int) $config['authentication_ttl_seconds'] + $timeout + 5)) {
            return MessageResult::failed(
                $this->name(),
                'authentication_expiry_too_soon',
                'Authentication expires before the confirmed template TTL and submission safety window.',
            );
        }

        try {
            $response = Http::asJson()
                ->acceptJson()
                ->withToken($config['access_token'])
                ->connectTimeout(min(5, $timeout))
                ->timeout($timeout)
                ->withOptions(['allow_redirects' => false])
                ->post(sprintf(
                    'https://graph.facebook.com/%s/%s/messages',
                    $config['graph_version'],
                    $config['phone_number_id'],
                ), $payload);
        } catch (ConnectionException) {
            return $this->unknown('connection_failed');
        }

        $status = $response->status();
        $code = $response->json('error.code');
        $errorCode = (is_int($code) || is_string($code)) && preg_match('/\A[0-9]{1,6}\z/', (string) $code) === 1
            ? (string) $code
            : (string) $status;
        $isTransient = $response->json('error.is_transient');
        $metadata = array_filter([
            'status' => $status,
            'error_code' => $errorCode,
            'is_transient' => is_bool($isTransient) ? $isTransient : null,
        ], static fn ($value) => $value !== null);

        if ($status >= 500 || $status === 408) {
            return $this->unknown($errorCode, $status);
        }

        if (! $response->successful()) {
            Log::warning('messaging.meta_cloud.rejected', $metadata);

            return MessageResult::failed(
                $this->name(),
                $errorCode,
                'Meta Cloud API rejected the WhatsApp template request.',
                ! in_array($status, [401, 403], true)
                    && ! in_array($errorCode, ['100', '190', '132001'], true)
                    && ($status === 429 || $isTransient === true),
            );
        }

        $id = $response->json('messages.0.id');

        if (! is_string($id) || preg_match('/\Awamid\.[A-Za-z0-9._+\/=-]+\z/', $id) !== 1) {
            return $this->unknown('missing_message_id', $status);
        }

        return MessageResult::accepted($this->name(), $id);
    }

    public function supports(string $channel): bool
    {
        $config = $this->config();

        return $this->senderReady($channel)
            && ($this->validTemplateName($config['invitation_template']) || $this->authenticationReady($config));
    }

    /**
     * The sender itself is usable: the channel is switched on, the
     * credentials and IDs are well formed and the operator confirmed the
     * number is registered. Says nothing about which templates exist.
     */
    public function senderReady(string $channel = OutboundMessage::CHANNEL_WHATSAPP): bool
    {
        if ($channel !== OutboundMessage::CHANNEL_WHATSAPP
            || config('messaging.channels.whatsapp.enabled', false) !== true) {
            return false;
        }

        $config = $this->config();

        foreach (['access_token', 'app_secret', 'verify_token'] as $key) {
            if (! is_string($config[$key]) || preg_match('/\A[!-~]+\z/', $config[$key]) !== 1) {
                return false;
            }
        }

        foreach (['app_id', 'waba_id', 'phone_number_id'] as $key) {
            if ((! is_string($config[$key]) && ! is_int($config[$key]))
                || preg_match('/\A[1-9][0-9]*\z/', (string) $config[$key]) !== 1) {
                return false;
            }
        }

        return $config['sender_ready'] === true
            && is_string($config['sender'])
            && preg_match('/\A\+?[0-9][0-9 ()-]*\z/', $config['sender']) === 1
            && PhoneNumber::parse($config['sender'], 'IL') !== null
            && is_string($config['graph_version'])
            && preg_match('/\Av[1-9][0-9]*\.0\z/', $config['graph_version']) === 1
            && is_string($config['template_language'])
            && preg_match('/\A[a-z]{2,3}(?:_[A-Z]{2})?\z/', $config['template_language']) === 1;
    }

    /**
     * The welcome lane needs the sender and its own approved template, not the
     * invitation template the workspace channel needs. Being ready for one
     * does not make the other ready.
     */
    public function supportsAccountWelcome(): bool
    {
        return $this->senderReady() && $this->validTemplateName($this->config()['welcome_template']);
    }

    public function name(): string
    {
        return 'meta_cloud';
    }

    private function validTemplateName(mixed $name): bool
    {
        return is_string($name) && preg_match('/\A[a-z0-9_]{1,512}\z/', $name) === 1;
    }

    /** @param array<string, mixed> $config */
    private function authenticationReady(array $config): bool
    {
        return $config['authentication_enabled'] === true
            && $this->validTemplateName($config['authentication_template'])
            && $config['authentication_template'] !== $config['invitation_template']
            && $config['authentication_ttl_confirmed'] === true
            && (is_int($config['authentication_ttl_seconds'])
                || (is_string($config['authentication_ttl_seconds']) && ctype_digit($config['authentication_ttl_seconds'])))
            && (int) $config['authentication_ttl_seconds'] >= 30
            && (int) $config['authentication_ttl_seconds'] <= 900;
    }

    private function validComponents(MetaTemplate $template, bool $authentication): bool
    {
        $components = $template->components;

        if (! array_is_list($components) || count($components) !== ($authentication ? 2 : 1)) {
            return false;
        }

        $body = $components[0];

        if (! is_array($body) || count($body) !== 2 || ($body['type'] ?? null) !== 'body'
            || ! $this->validTextParameters($body['parameters'] ?? null, $authentication ? 1 : 4)) {
            return false;
        }

        if (! $authentication) {
            $url = $body['parameters'][3]['text'];

            return filter_var($url, FILTER_VALIDATE_URL) !== false
                && in_array(strtolower((string) parse_url($url, PHP_URL_SCHEME)), ['http', 'https'], true);
        }

        $code = $body['parameters'][0]['text'];
        $button = $components[1];

        return mb_strlen($code, 'UTF-8') <= 15
            && is_array($button) && count($button) === 4
            && ($button['type'] ?? null) === 'button'
            && ($button['sub_type'] ?? null) === 'url'
            && in_array($button['index'] ?? null, ['0', 0], true)
            && $this->validTextParameters($button['parameters'] ?? null, 1)
            && $button['parameters'][0]['text'] === $code;
    }

    /**
     * Exactly the welcome's shape and nothing else: a VIDEO header carrying an
     * https link, two single-line body parameters, and one dynamic URL suffix
     * for the first button. Other purposes never reach this check, so their
     * validation is exactly as strict as it was.
     */
    private function validWelcomeComponents(MetaTemplate $template): bool
    {
        $components = $template->components;

        if (! array_is_list($components) || count($components) !== 3) {
            return false;
        }

        [$header, $body, $button] = $components;

        $video = is_array($header) && count($header) === 2 && ($header['type'] ?? null) === 'header'
            && is_array($header['parameters'] ?? null) && array_is_list($header['parameters'])
            && count($header['parameters']) === 1
            && is_array($header['parameters'][0]) && count($header['parameters'][0]) === 2
            && ($header['parameters'][0]['type'] ?? null) === 'video'
            && is_array($header['parameters'][0]['video'] ?? null)
            && array_keys($header['parameters'][0]['video']) === ['link']
            && MetaTemplateFactory::videoLink($header['parameters'][0]['video']['link']);

        $texts = is_array($body) && count($body) === 2 && ($body['type'] ?? null) === 'body'
            && $this->validTextParameters($body['parameters'] ?? null, 2)
            && MetaTemplateFactory::parameterText($body['parameters'][0]['text'])
            && MetaTemplateFactory::parameterText($body['parameters'][1]['text']);

        $link = is_array($button) && count($button) === 4
            && ($button['type'] ?? null) === 'button'
            && ($button['sub_type'] ?? null) === 'url'
            && in_array($button['index'] ?? null, ['0', 0], true)
            && $this->validTextParameters($button['parameters'] ?? null, 1)
            && MetaTemplateFactory::urlSuffix($button['parameters'][0]['text']);

        return $video && $texts && $link;
    }

    private function validTextParameters(mixed $parameters, int $count): bool
    {
        if (! is_array($parameters) || ! array_is_list($parameters) || count($parameters) !== $count) {
            return false;
        }

        foreach ($parameters as $parameter) {
            if (! is_array($parameter) || count($parameter) !== 2 || ($parameter['type'] ?? null) !== 'text'
                || ! is_string($parameter['text'] ?? null)
                || ! mb_check_encoding($parameter['text'], 'UTF-8')
                || preg_match('/\S/u', $parameter['text']) !== 1) {
                return false;
            }
        }

        return true;
    }

    private function unknown(string $errorCode, ?int $status = null): MessageResult
    {
        Log::warning('messaging.meta_cloud.unknown', array_filter([
            'status' => $status,
            'error_code' => $errorCode,
        ], static fn ($value) => $value !== null));

        return MessageResult::unknown($this->name(), $errorCode);
    }

    /** @return array<string, mixed> */
    private function config(): array
    {
        return array_merge([
            'access_token' => null,
            'app_secret' => null,
            'verify_token' => null,
            'app_id' => null,
            'waba_id' => null,
            'phone_number_id' => null,
            'sender' => null,
            'sender_ready' => false,
            'graph_version' => 'v26.0',
            'timeout_seconds' => 10,
            'invitation_template' => null,
            'authentication_template' => null,
            'welcome_template' => null,
            'template_language' => 'he',
            'authentication_enabled' => false,
            'authentication_ttl_seconds' => 60,
            'authentication_ttl_confirmed' => false,
        ], (array) config('messaging.meta', []));
    }
}
