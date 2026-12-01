<?php

declare(strict_types=1);

namespace App\Services\Evidence\Trust;

use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\EvidenceCoreException;
use App\Services\Evidence\Core\Jws;
use App\Services\Evidence\Core\TrustBundle;
use App\Services\Evidence\Core\VerifiedJws;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use Throwable;

final class PinnedTrust
{
    private ?array $bundleArray = null;
    private ?TrustBundle $bundle = null;

    public function __construct(private readonly EvidencePlane $plane)
    {
    }

    public function bundle(): TrustBundle
    {
        return $this->bundle ??= TrustBundle::fromValue($this->bundleArray());
    }

    public function bundleArray(): array
    {
        if ($this->bundleArray !== null) {
            return $this->bundleArray;
        }

        $path = rtrim((string) config('evidence.trust.path'), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . config('evidence.environment') . '.json';
        if (is_file($path) && is_readable($path)) {
            try {
                $decoded = CanonicalJson::decodeCanonical(file_get_contents($path) ?: '');
                $array = $this->asArray($decoded);
                $this->validateBundleArray($array);

                return $this->bundleArray = $array;
            } catch (Throwable $e) {
                throw new TrustNotPinned('Pinned evidence trust bundle is invalid.', 0, $e);
            }
        }

        if ($this->plane instanceof FakeEvidencePlane && ! app()->environment('production') && config('evidence.environment') !== 'production') {
            $array = $this->plane->trustBundle();
            $this->validateBundleArray($array);

            return $this->bundleArray = $array;
        }

        throw new TrustNotPinned('Evidence trust bundle is not pinned.');
    }

    public function verify(string $compactJws, string|array $typ): VerifiedJws
    {
        return Jws::verify($compactJws, $this->bundle(), $typ, (string) config('evidence.environment'));
    }

    /** @return array{ok: bool, missing: list<string>, unexpected: list<string>, changed: list<string>, error?: string} */
    public function drift(): array
    {
        try {
            $pinned = $this->byKid($this->bundleArray());
            $plane = $this->byKid($this->plane->trustBundle());
        } catch (Throwable $e) {
            return ['ok' => false, 'missing' => [], 'unexpected' => [], 'changed' => [], 'error' => 'plane_unreachable'];
        }

        $missing = array_values(array_diff(array_keys($plane), array_keys($pinned)));
        $unexpected = array_values(array_diff(array_keys($pinned), array_keys($plane)));
        $changed = [];
        foreach (array_intersect(array_keys($pinned), array_keys($plane)) as $kid) {
            foreach (['jwk', 'purposes', 'not_before', 'retired_at', 'revoked_at'] as $field) {
                if (! self::sameValue($pinned[$kid][$field] ?? null, $plane[$kid][$field] ?? null)) {
                    $changed[] = $kid;
                    break;
                }
            }
        }
        sort($missing);
        sort($unexpected);
        sort($changed);

        return ['ok' => $missing === [] && $unexpected === [] && $changed === [], 'missing' => $missing, 'unexpected' => $unexpected, 'changed' => $changed];
    }

    /**
     * Member order is not part of a key. The pinned file is canonical JSON with
     * sorted members, while the plane sends its JWK members in its own order, so
     * a strict array comparison would report every key as changed.
     */
    private static function sameValue(mixed $pinned, mixed $plane): bool
    {
        try {
            return CanonicalJson::encode($pinned) === CanonicalJson::encode($plane);
        } catch (Throwable) {
            return false;
        }
    }

    private function validateBundleArray(array $array): void
    {
        if (($array['environment'] ?? null) !== config('evidence.environment')) {
            throw new TrustNotPinned('Pinned evidence trust bundle environment does not match.');
        }
        TrustBundle::fromValue($array);
    }

    private function asArray(mixed $value): array
    {
        if (is_object($value) && method_exists($value, 'toArray')) {
            $value = $value->toArray();
        }
        if (! is_array($value)) {
            throw new EvidenceCoreException('schema', 'Trust bundle must be an object.');
        }

        return $this->plain($value);
    }

    private function plain(mixed $value): mixed
    {
        if (is_object($value) && method_exists($value, 'toArray')) {
            $value = $value->toArray();
        }
        if (is_array($value)) {
            return array_map(fn (mixed $item): mixed => $this->plain($item), $value);
        }

        return $value;
    }

    /** @return array<string, array<string, mixed>> */
    private function byKid(array $bundle): array
    {
        $keys = [];
        foreach ($this->plain($bundle['keys'] ?? []) as $key) {
            if (is_array($key) && is_string($key['kid'] ?? null)) {
                $keys[$key['kid']] = $key;
            }
        }

        return $keys;
    }
}
