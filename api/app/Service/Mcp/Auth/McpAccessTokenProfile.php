<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Contracts\Grant;
use Carbon\CarbonImmutable;
use DateTimeImmutable;
use Illuminate\Support\Str;
use JsonException;
use Lcobucci\JWT\Encoding\JoseEncoder;
use Lcobucci\JWT\Exception as JwtException;
use Lcobucci\JWT\Signer\Key\InMemory;
use Lcobucci\JWT\Signer\Rsa\Sha256;
use Lcobucci\JWT\Token\Parser;
use Lcobucci\JWT\UnencryptedToken;
use Lcobucci\JWT\Validation\Constraint\SignedWith;
use Lcobucci\JWT\Validation\Constraint\StrictValidAt;
use Lcobucci\JWT\Validation\Validator;
use Psr\Clock\ClockInterface;
use SensitiveParameter;
use stdClass;

final readonly class McpAccessTokenProfile
{
    public function __construct(private McpOAuthConfig $config)
    {
    }

    public function verify(#[SensitiveParameter] string $credential): UnencryptedToken
    {
        $token = $this->verifyIssuance($credential);
        $clock = new class () implements ClockInterface {
            public function now(): DateTimeImmutable
            {
                return CarbonImmutable::now()->toDateTimeImmutable();
            }
        };
        if (! (new Validator())->validate($token, new StrictValidAt($clock))) {
            throw new McpOAuthException('invalid_token', 401);
        }

        return $token;
    }

    /** Expired issuance evidence can withdraw authority; it can never authenticate a request. */
    public function verifyRevocationProof(#[SensitiveParameter] string $credential): ?UnencryptedToken
    {
        try {
            return $this->verifyIssuance($credential);
        } catch (McpOAuthException $exception) {
            if ($exception->error !== 'invalid_token' || $exception->status !== 401) {
                throw $exception;
            }

            return null;
        }
    }

    private function verifyIssuance(#[SensitiveParameter] string $credential): UnencryptedToken
    {
        if (strlen($credential) > 16384
            || preg_match('/\A[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\z/D', $credential) !== 1) {
            throw new McpOAuthException('invalid_token', 401);
        }
        $encoder = new JoseEncoder();
        try {
            $parts = explode('.', $credential);
            $header = json_decode($encoder->base64UrlDecode($parts[0]), false, 4, JSON_THROW_ON_ERROR);
            $claims = json_decode($encoder->base64UrlDecode($parts[1]), false, 4, JSON_THROW_ON_ERROR);
            $this->assertWireClaims($header, $claims);
            $token = (new Parser($encoder))->parse($credential);
        } catch (JwtException|JsonException) {
            throw new McpOAuthException('invalid_token', 401);
        }
        $key = $this->config->key('public');
        if (! $token instanceof UnencryptedToken || ! (new Validator())->validate($token, new SignedWith(
            new Sha256(),
            InMemory::plainText($key->getKeyContents(), $key->getPassPhrase() ?? ''),
        ))) {
            throw new McpOAuthException('invalid_token', 401);
        }

        return $token;
    }

    private function assertWireClaims(mixed $header, mixed $claims): void
    {
        if (! $header instanceof stdClass || ! $claims instanceof stdClass) {
            throw new McpOAuthException('invalid_token', 401);
        }
        $headers = array_keys(get_object_vars($header));
        $keys = array_keys(get_object_vars($claims));
        sort($headers, SORT_STRING);
        sort($keys, SORT_STRING);
        if ($headers !== ['alg', 'typ'] || $header->alg !== 'RS256' || $header->typ !== 'at+jwt'
            || $keys !== ['aud', 'client_id', 'exp', 'iat', 'iss', 'jti', 'nbf', 'scope', 'sub']
            || $claims->aud !== $this->config->resource() || $claims->iss !== $this->config->issuer()
            || ! is_string($claims->client_id) || $claims->client_id === '' || strlen($claims->client_id) > 2048
            || ! is_string($claims->sub) || ! Str::isUuid($claims->sub)
            || ! is_string($claims->jti) || preg_match('/\A[a-f0-9]{80}\z/D', $claims->jti) !== 1
            || ! is_string($claims->scope) || strlen($claims->scope) > 4096) {
            throw new McpOAuthException('invalid_token', 401);
        }
        foreach (['iat', 'nbf', 'exp'] as $date) {
            if (! is_int($claims->{$date}) || $claims->{$date} < 0 || $claims->{$date} > 9007199254740991) {
                throw new McpOAuthException('invalid_token', 401);
            }
        }
        $scopes = explode(' ', $claims->scope);
        if ($claims->nbf < $claims->iat || $claims->exp <= $claims->nbf
            || ! in_array('mcp:use', $scopes, true) || count(array_unique($scopes, SORT_STRING)) !== count($scopes)
            || array_diff($scopes, ['mcp:use', ...array_column(Grant::cases(), 'value')]) !== []) {
            throw new McpOAuthException('invalid_token', 401);
        }
    }
}
