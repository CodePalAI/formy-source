<?php

namespace Tests\Helpers;

use App\Service\Mcp\Auth\McpOAuthConfig;
use Lcobucci\JWT\Encoding\JoseEncoder;
use Lcobucci\JWT\Signer\Key\InMemory;
use Lcobucci\JWT\Signer\Rsa\Sha256;

final class McpTokenClaims
{
    public static function decode(string $credential): array
    {
        $encoder = new JoseEncoder();
        $parts = explode('.', $credential);

        return [
            json_decode($encoder->base64UrlDecode($parts[0]), true, 8, JSON_THROW_ON_ERROR),
            json_decode($encoder->base64UrlDecode($parts[1]), true, 8, JSON_THROW_ON_ERROR),
        ];
    }

    /** Maintained signing with deliberately malformed claim types for negative validation cases. */
    public static function sign(array $header, array $claims): string
    {
        $encoder = new JoseEncoder();
        $payload = $encoder->base64UrlEncode(json_encode($header, JSON_THROW_ON_ERROR))
            .'.'.$encoder->base64UrlEncode(json_encode($claims, JSON_THROW_ON_ERROR));
        $key = app(McpOAuthConfig::class)->key('private');
        $signature = (new Sha256())->sign($payload, InMemory::plainText($key->getKeyContents(), $key->getPassPhrase() ?? ''));

        return $payload.'.'.$encoder->base64UrlEncode($signature);
    }
}
