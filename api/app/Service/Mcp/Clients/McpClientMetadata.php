<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Schemas\JsonValue;
use Illuminate\Support\Str;
use JsonException;
use LogicException;
use stdClass;

final readonly class McpClientMetadata
{
    private const OPTIONAL = [
        'application_type', 'client_uri', 'logo_uri', 'policy_uri', 'tos_uri', 'contacts',
        'scope', 'software_id', 'software_version', 'jwks_uri', 'token_endpoint_auth_signing_alg',
        'token_endpoint_auth_methods_supported',
    ];

    // Grants a client may declare that Formy never issues. Claude.ai's metadata document lists
    // jwt-bearer; it is dropped from the registration rather than failing the whole client.
    private const IGNORED_GRANTS = ['urn:ietf:params:oauth:grant-type:jwt-bearer'];

    private function __construct(
        public ?string $protocolId,
        public McpClientRegistrationMode $mode,
        public string $profileId,
        public string $profileFingerprint,
        public array $registration,
        public array $declaredMethods,
        public ?string $declaredScope,
    ) {
    }

    public static function cimd(McpClientMetadataUrl $url, string $json, McpClientProfile $profile): self
    {
        if (strlen($json) > 5120 || ! $profile->acceptsIdentifier($url)) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        try {
            $metadata = json_decode($json, false, 8, JSON_THROW_ON_ERROR);
            self::assertUniqueKeys($json);
        } catch (JsonException) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        if (! $metadata instanceof stdClass || ($metadata->client_id ?? null) !== $url->value) {
            throw new McpOAuthException('invalid_client_metadata');
        }

        return self::validated($metadata, $profile, $url->value, McpClientRegistrationMode::Cimd);
    }

    public static function registered(
        stdClass $metadata,
        McpClientProfile $profile,
        McpClientRegistrationMode $mode = McpClientRegistrationMode::PreRegistered,
    ): self {
        if ($mode === McpClientRegistrationMode::Cimd || ($mode === McpClientRegistrationMode::Dynamic && ! $profile->dynamic)) {
            throw new McpOAuthException('invalid_client_metadata');
        }

        return self::validated($metadata, $profile, null, $mode);
    }

    public function assigned(string $protocolId): self
    {
        if ($this->protocolId !== null || $this->mode === McpClientRegistrationMode::Cimd || ! Str::isUuid($protocolId)) {
            throw new LogicException('Only a new managed registration can receive its generated client identifier.');
        }

        return new self(
            $protocolId,
            $this->mode,
            $this->profileId,
            $this->profileFingerprint,
            $this->registration,
            $this->declaredMethods,
            $this->declaredScope
        );
    }

    public function snapshot(): array
    {
        return [
            'protocol_id' => $this->protocolId,
            'registration_mode' => $this->mode->value,
            'profile_id' => $this->profileId,
            'profile_fingerprint' => $this->profileFingerprint,
            'registration' => $this->registration,
            'declared_methods' => $this->declaredMethods,
            'declared_scope' => $this->declaredScope,
        ];
    }

    public function fingerprint(): string
    {
        $snapshot = $this->snapshot();
        $snapshot['registration'] = (object) $snapshot['registration'];

        return hash('sha256', JsonValue::canonical((object) $snapshot));
    }

    private static function validated(stdClass $metadata, McpClientProfile $profile, ?string $protocolId, McpClientRegistrationMode $mode): self
    {
        $required = ['client_name', 'redirect_uris', 'token_endpoint_auth_method', 'grant_types', 'response_types'];
        $keys = array_keys(get_object_vars($metadata));
        if (array_diff($required, $keys) || array_diff($keys, [...$required, ...self::OPTIONAL, ...($protocolId === null ? [] : ['client_id'])])) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        self::plainString($metadata->client_name, 160);
        $redirects = self::stringList($metadata->redirect_uris, 5);
        foreach ($redirects as $redirect) {
            if (! $profile->acceptsRedirect($redirect)) {
                throw new McpOAuthException('invalid_client_metadata');
            }
        }
        $grants = array_values(array_diff(
            self::stringList($metadata->grant_types, 2 + count(self::IGNORED_GRANTS)),
            self::IGNORED_GRANTS,
        ));
        sort($grants, SORT_STRING);
        if ($grants !== ['authorization_code', 'refresh_token'] || self::stringList($metadata->response_types, 1) !== ['code']
            || (property_exists($metadata, 'application_type') && $metadata->application_type !== $profile->applicationType)) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        $methods = self::methods($metadata, $profile, $protocolId !== null);
        foreach (['client_uri', 'logo_uri', 'policy_uri', 'tos_uri', 'jwks_uri'] as $field) {
            if (property_exists($metadata, $field)) {
                self::auxiliaryUrl($metadata->{$field});
            }
        }
        foreach (['software_id', 'software_version', 'scope'] as $field) {
            if (property_exists($metadata, $field)) {
                self::plainString($metadata->{$field}, $field === 'scope' ? 4096 : 160);
            }
        }
        if (property_exists($metadata, 'contacts')) {
            foreach (self::stringList($metadata->contacts, 5) as $contact) {
                self::plainString($contact, 254);
            }
        }
        if (property_exists($metadata, 'token_endpoint_auth_signing_alg')
            && (! $profile->openAiPluralMethods || $metadata->token_endpoint_auth_signing_alg !== 'RS256')) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        sort($redirects, SORT_STRING);
        sort($methods, SORT_STRING);

        return new self($protocolId, $mode, $profile->id, $profile->fingerprint(), [
            'client_name' => $metadata->client_name,
            'redirect_uris' => $redirects,
            'token_endpoint_auth_method' => $profile->tokenEndpointAuthMethod,
            'grant_types' => $grants,
            'response_types' => ['code'],
            'application_type' => $profile->applicationType,
        ], $methods, $metadata->scope ?? null);
    }

    private static function methods(stdClass $metadata, McpClientProfile $profile, bool $cimd): array
    {
        $singular = $metadata->token_endpoint_auth_method;
        if (! is_string($singular)) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        $plural = property_exists($metadata, 'token_endpoint_auth_methods_supported')
            ? self::stringList($metadata->token_endpoint_auth_methods_supported, 2) : [$singular];
        if (property_exists($metadata, 'token_endpoint_auth_methods_supported') && (! $cimd || ! $profile->openAiPluralMethods)) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        if ($cimd && array_diff($plural, ['none', 'private_key_jwt'])) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        if (! in_array($singular, $plural, true)
            || ! in_array($profile->tokenEndpointAuthMethod, $plural, true)
            || ($singular !== $profile->tokenEndpointAuthMethod
                && ! ($cimd && $profile->openAiPluralMethods && $singular === 'private_key_jwt'))
            || (! $profile->openAiPluralMethods && $plural !== [$profile->tokenEndpointAuthMethod])) {
            throw new McpOAuthException('invalid_client_metadata');
        }

        return $plural;
    }

    private static function stringList(mixed $value, int $maximum): array
    {
        if (! is_array($value) || ! array_is_list($value) || $value === [] || count($value) > $maximum) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        foreach ($value as $item) {
            self::plainString($item, 2048);
        }
        if (count(array_unique($value)) !== count($value)) {
            throw new McpOAuthException('invalid_client_metadata');
        }

        return $value;
    }

    private static function plainString(mixed $value, int $maximum): void
    {
        if (! is_string($value) || $value === '' || strlen($value) > $maximum || ! mb_check_encoding($value, 'UTF-8')
            || preg_match('/[\p{C}<>]/u', $value)) {
            throw new McpOAuthException('invalid_client_metadata');
        }
    }

    private static function auxiliaryUrl(mixed $value): void
    {
        self::plainString($value, 2048);
        $parts = parse_url($value);
        if (! is_array($parts) || ($parts['scheme'] ?? null) !== 'https'
            || ! McpClientMetadataUrl::publicHostName($parts['host'] ?? '')
            || array_intersect(array_keys($parts), ['user', 'pass', 'fragment'])
            || preg_match('/[^\x21-\x7e]|\\\\/', $value)) {
            throw new McpOAuthException('invalid_client_metadata');
        }
    }

    /** Native JSON validates the grammar; this bounded lexical pass rejects equivalent duplicate keys. */
    private static function assertUniqueKeys(string $json): void
    {
        preg_match_all('/"(?:[^"\\\\]|\\\\.)*"/s', $json, $strings, PREG_OFFSET_CAPTURE);
        $seen = [];
        foreach ($strings[0] as [$literal, $offset]) {
            $end = $offset + strlen($literal);
            $end += strspn($json, " \r\n\t", $end);
            if (($json[$end] ?? '') !== ':') {
                continue;
            }
            $key = json_decode($literal, true, 2, JSON_THROW_ON_ERROR);
            if (isset($seen[$key])) {
                throw new McpOAuthException('invalid_client_metadata');
            }
            $seen[$key] = true;
        }
    }
}
