<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;

final readonly class McpClientMetadataFetcher
{
    public function __construct(
        private McpClientDnsResolver $resolver,
        private McpClientAddressPolicy $addresses,
        private McpPinnedMetadataHttp $http,
        private McpClientMetadataLimits $limits,
    ) {
    }

    public function fetch(McpClientMetadataUrl $url, McpClientProfile $profile, McpMetadataDeadline $deadline): McpFetchedClientMetadata
    {
        if (! $profile->acceptsIdentifier($url)) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        $addresses = $this->resolver->resolve($url, $deadline);
        if ($addresses === [] || ! array_is_list($addresses) || count($addresses) > $this->limits->maxAddresses) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        $this->addresses->assertAllowed($url, $addresses);
        $deadline->remainingMilliseconds();
        foreach ($addresses as $address) {
            if (filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                return $this->http->get($url, $address, $deadline);
            }
        }

        return $this->http->get($url, $addresses[0], $deadline);
    }
}
