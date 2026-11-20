<?php

namespace App\Service\Costs;

use Aws\Credentials\CredentialProvider;
use Aws\Credentials\Credentials;
use Aws\Credentials\CredentialsInterface;
use Aws\Signature\SignatureV4;
use Closure;
use GuzzleHttp\Psr7\Request;
use Throwable;

/**
 * Signs the few AWS calls /admin/costs makes (Cost Explorer, SES account)
 * with SigV4, so they go out through Laravel's HTTP client: in parallel with
 * every other provider, and fakeable in tests. The SDK's own clients for these
 * services are not installed (composer.json keeps a short service list).
 *
 * Credentials come from the same chain the SDK clients use: the ECS task role
 * in production, the AWS_* keys locally.
 */
class AwsSigner
{
    private ?CredentialsInterface $credentials = null;

    /** @param  (Closure(): CredentialsInterface)|null  $resolver */
    public function __construct(private ?Closure $resolver = null)
    {
    }

    public function credentials(): CredentialsInterface
    {
        if ($this->credentials !== null && ! $this->credentials->isExpired()) {
            return $this->credentials;
        }

        try {
            $resolved = $this->resolver !== null
                ? ($this->resolver)()
                : $this->defaultCredentials();
        } catch (Throwable) {
            throw CheckFailed::setup('aws_credentials_missing');
        }

        if (! $resolved instanceof CredentialsInterface || $resolved->getAccessKeyId() === '') {
            throw CheckFailed::setup('aws_credentials_missing');
        }

        return $this->credentials = $resolved;
    }

    /**
     * The headers that make a request valid, Host excepted (the HTTP client
     * sets it from the same URL).
     *
     * @param  array<string, string>  $headers
     * @return array<string, string>
     */
    public function sign(string $method, string $url, string $service, string $region, array $headers = [], string $body = ''): array
    {
        $request = new Request($method, $url, $headers, $body);
        $signed = (new SignatureV4($service, $region))->signRequest($request, $this->credentials());

        $result = [];
        foreach ($signed->getHeaders() as $name => $values) {
            if (strcasecmp($name, 'Host') === 0) {
                continue;
            }
            $result[$name] = implode(', ', $values);
        }

        return $result;
    }

    private function defaultCredentials(): CredentialsInterface
    {
        $key = config('services.ses.key');
        $secret = config('services.ses.secret');
        if (is_string($key) && $key !== '' && is_string($secret) && $secret !== '') {
            return new Credentials($key, $secret);
        }

        return CredentialProvider::defaultProvider(['timeout' => 2])()->wait();
    }
}
