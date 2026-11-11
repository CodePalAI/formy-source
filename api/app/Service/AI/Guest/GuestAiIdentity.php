<?php

namespace App\Service\AI\Guest;

/**
 * How the converter recognises a guest without keeping who they are.
 *
 * An IP address and a browser's id are needed to count a guest's conversions
 * against the daily limits, and for nothing else. They are only ever stored
 * and compared as keyed hashes, so a counter, a capability row or a cache key
 * holds nothing that names a network or a device.
 */
final class GuestAiIdentity
{
    /** The header a browser sends its random, locally kept id in. */
    public const DEVICE_HEADER = 'X-Formy-Guest-Device';

    /**
     * An IP address as the limits count it.
     *
     * IPv4 as it is. IPv6 by its /64, because that is what one subscriber is
     * given - counting single addresses would let one phone mint a fresh limit
     * every request.
     */
    public static function ipKey(string $ip): string
    {
        return self::keyed('ip|' . self::network($ip));
    }

    /**
     * The browser's id, when it sent a well-formed one. Anything else counts as
     * no id: the guest is then held to the IP limit alone.
     */
    public static function deviceKey(?string $deviceId): ?string
    {
        if (! is_string($deviceId) || preg_match('/^[A-Za-z0-9_-]{16,64}$/D', $deviceId) !== 1) {
            return null;
        }

        return self::keyed('device|' . $deviceId);
    }

    public static function network(string $ip): string
    {
        $packed = @inet_pton(trim($ip));

        if ($packed === false) {
            return trim($ip);
        }

        if (strlen($packed) === 16) {
            // An IPv4 address carried in IPv6 (::ffff:a.b.c.d) is that IPv4 address.
            if (str_starts_with($packed, str_repeat("\0", 10) . "\xff\xff")) {
                return (string) inet_ntop(substr($packed, 12));
            }

            return inet_ntop(substr($packed, 0, 8) . str_repeat("\0", 8)) . '/64';
        }

        return (string) inet_ntop($packed);
    }

    private static function keyed(string $value): string
    {
        return hash_hmac('sha256', $value, (string) config('app.key'));
    }
}
