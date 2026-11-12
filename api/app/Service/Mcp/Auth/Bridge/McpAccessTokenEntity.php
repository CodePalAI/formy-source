<?php

namespace App\Service\Mcp\Auth\Bridge;

use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;
use Laravel\Passport\Bridge\AccessToken;
use Lcobucci\JWT\Configuration;
use Lcobucci\JWT\Encoding\ChainedFormatter;
use Lcobucci\JWT\Signer\Key\InMemory;
use Lcobucci\JWT\Signer\Rsa\Sha256;
use League\OAuth2\Server\CryptKeyInterface;
use League\OAuth2\Server\Entities\ClientEntityInterface;
use League\OAuth2\Server\Entities\ScopeEntityInterface;
use SensitiveParameter;

final class McpAccessTokenEntity extends AccessToken
{
    private CryptKeyInterface $signingKey;

    public function __construct(?string $userIdentifier, array $scopes, ClientEntityInterface $client, private McpOAuthConfig $config)
    {
        parent::__construct($userIdentifier, $scopes, $client);
    }

    public function setPrivateKey(#[SensitiveParameter] CryptKeyInterface $privateKey): void
    {
        parent::setPrivateKey($privateKey);
        $this->signingKey = $privateKey;
    }

    public function toString(): string
    {
        $subject = $this->getUserIdentifier();
        $now = CarbonImmutable::now()->startOfSecond()->toDateTimeImmutable();
        if ($subject === null || ! Str::isUuid($subject) || $this->getExpiryDateTime() <= $now) {
            throw new McpOAuthException('invalid_grant');
        }
        $publicKey = $this->config->key('public');
        $configuration = Configuration::forAsymmetricSigner(
            new Sha256(),
            InMemory::plainText($this->signingKey->getKeyContents(), $this->signingKey->getPassPhrase() ?? ''),
            InMemory::plainText($publicKey->getKeyContents(), $publicKey->getPassPhrase() ?? ''),
        );

        return $configuration->builder(ChainedFormatter::withUnixTimestampDates())
            ->withHeader('typ', 'at+jwt')
            ->issuedBy($this->config->issuer())
            ->permittedFor($this->config->resource())
            ->identifiedBy($this->getIdentifier())
            ->issuedAt($now)
            ->canOnlyBeUsedAfter($now)
            ->expiresAt($this->getExpiryDateTime())
            ->relatedTo($subject)
            ->withClaim('client_id', $this->getClient()->getIdentifier())
            ->withClaim('scope', implode(' ', array_map(
                static fn (ScopeEntityInterface $scope): string => $scope->getIdentifier(),
                $this->getScopes(),
            )))
            ->getToken($configuration->signer(), $configuration->signingKey())
            ->toString();
    }
}
