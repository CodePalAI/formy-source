<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use Symfony\Component\HttpFoundation\IpUtils;

final class McpPublicClientAddresses implements McpClientAddressPolicy
{
    // IANA special-purpose registries (2025-10-09), plus Azure's platform virtual address.
    private const IPV4_SPECIAL = [
        '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8',
        '168.63.129.16/32', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24',
        '192.31.196.0/24', '192.52.193.0/24', '192.88.99.0/24', '192.168.0.0/16',
        '192.175.48.0/24', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24',
        '224.0.0.0/4', '240.0.0.0/4',
    ];

    private const IPV6_SPECIAL = [
        '2001::/23', '2001:db8::/32', '2002::/16', '2620:4f:8000::/48', '3ffe::/16', '3fff::/20',
    ];

    public function assertAllowed(McpClientMetadataUrl $url, array $addresses): void
    {
        if ($addresses === [] || ! array_is_list($addresses) || count($addresses) > 16) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        foreach ($addresses as $address) {
            if (! is_string($address) || ! self::isPublic($address)) {
                throw new McpOAuthException('invalid_client_metadata');
            }
        }
    }

    public static function isPublic(string $address): bool
    {
        if (filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            return ! IpUtils::checkIp($address, self::IPV4_SPECIAL);
        }
        if (! filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
            return false;
        }

        // Only ordinary global unicast is eligible, never mapped/translated or local address families.
        return IpUtils::checkIp($address, '2000::/3') && ! IpUtils::checkIp($address, self::IPV6_SPECIAL);
    }
}
