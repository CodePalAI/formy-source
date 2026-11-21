<?php

namespace App\Service\Mcp\Auth;

/** Server-stored reference only, never accepted from tool/browser arguments as authority. */
final readonly class McpCredentialReference
{
    private const IDENTIFIER_TYPES = [
        'user_id' => 'int',
        'principal_id' => 'string',
        'client_id' => 'string',
        'connection_id' => 'string',
        'consent_id' => 'string',
        'consent_version' => 'int',
        'policy_version' => 'int',
        'issuer' => 'string',
        'resource' => 'string',
    ];

    public array $identifiers;

    public function __construct(
        array $identifiers,
        public string $tokenId,
        public string $familyId,
        public array $tokenScopes,
        public string $authorityFingerprint,
    ) {
        if (count($identifiers) !== count(self::IDENTIFIER_TYPES)) {
            throw new McpOAuthException('invalid_token', 401);
        }
        $normalized = [];
        foreach (self::IDENTIFIER_TYPES as $key => $type) {
            if (! array_key_exists($key, $identifiers) || get_debug_type($identifiers[$key]) !== $type) {
                throw new McpOAuthException('invalid_token', 401);
            }
            $normalized[$key] = $identifiers[$key];
        }
        $this->identifiers = $normalized;
    }

    public static function fromContext(McpCredentialContext $context): self
    {
        return new self(
            $context->identifiers(),
            $context->tokenId,
            $context->familyId,
            $context->tokenScopes,
            $context->authorityFingerprint()
        );
    }
}
