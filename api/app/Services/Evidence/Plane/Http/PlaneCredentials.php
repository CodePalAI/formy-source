<?php

declare(strict_types=1);

namespace App\Services\Evidence\Plane\Http;

use Aws\Credentials\Credentials;
use Aws\Credentials\CredentialsInterface;
use Aws\Sts\StsClient;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use RuntimeException;

final class PlaneCredentials
{
    public function __construct(private readonly ?StsClient $sts = null)
    {
    }

    public function forRole(string $role): CredentialsInterface
    {
        if (! in_array($role, ['capture', 'control'], true)) {
            throw new RuntimeException('Invalid evidence plane role.');
        }

        $key = $this->cacheKey($role);
        $cached = Cache::get($key);
        if (is_string($cached)) {
            $data = Crypt::decrypt($cached);
            if (is_array($data) && CarbonImmutable::parse($data['expires_at'])->subSeconds(120)->isFuture()) {
                return new Credentials($data['access_key'], $data['secret_key'], $data['token'], CarbonImmutable::parse($data['expires_at'])->getTimestamp());
            }
        }

        return Cache::lock($key . '.lock', 10)->block(5, function () use ($key, $role): CredentialsInterface {
            $cached = Cache::get($key);
            if (is_string($cached)) {
                $data = Crypt::decrypt($cached);
                if (is_array($data) && CarbonImmutable::parse($data['expires_at'])->subSeconds(120)->isFuture()) {
                    return new Credentials($data['access_key'], $data['secret_key'], $data['token'], CarbonImmutable::parse($data['expires_at'])->getTimestamp());
                }
            }

            $result = $this->client()->assumeRole([
                'RoleArn' => (string) config("evidence.plane_{$role}_role_arn"),
                'RoleSessionName' => 'formy-' . $role . '-' . bin2hex(random_bytes(4)),
                'DurationSeconds' => 900,
            ]);
            $credentials = $result['Credentials'] ?? [];
            $expiresAt = CarbonImmutable::parse($credentials['Expiration'])->utc();
            $data = [
                'access_key' => (string) $credentials['AccessKeyId'],
                'secret_key' => (string) $credentials['SecretAccessKey'],
                'token' => (string) $credentials['SessionToken'],
                'expires_at' => $expiresAt->toJSON(),
            ];
            Cache::put($key, Crypt::encrypt($data), $expiresAt->subSeconds(120));

            return new Credentials($data['access_key'], $data['secret_key'], $data['token'], $expiresAt->getTimestamp());
        });
    }

    public function forget(string $role): void
    {
        if (! in_array($role, ['capture', 'control'], true)) {
            throw new RuntimeException('Invalid evidence plane role.');
        }

        Cache::forget($this->cacheKey($role));
    }

    public function cacheKey(string $role): string
    {
        if (! in_array($role, ['capture', 'control'], true)) {
            throw new RuntimeException('Invalid evidence plane role.');
        }

        return "evidence.plane.credentials.{$role}." . sha1((string) config("evidence.plane_{$role}_role_arn"));
    }

    private function client(): StsClient
    {
        return $this->sts ?? new StsClient([
            'version' => '2011-06-15',
            'region' => config('evidence.plane_sts_region'),
            'sts_regional_endpoints' => 'regional',
        ]);
    }
}
