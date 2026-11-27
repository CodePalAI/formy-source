<?php

namespace App\Service\Studio\Engine;

/**
 * The docs engines' addresses, for spreading calls over several of them.
 *
 * The engine's Cloud Map name (`docs.formy.local`) is a MULTIVALUE record
 * with one A record per running engine, and the resolver's ordering cannot
 * be relied on to spread calls between them. {@see DocsEngineClient} picks
 * one itself and pins the call to it.
 */
class EngineAddresses
{
    /**
     * The IPv4 addresses the host resolves to now; empty for an IP literal or
     * a name that does not resolve.
     *
     * @return list<string>
     */
    public function resolve(string $host): array
    {
        if ($host === '' || filter_var($host, FILTER_VALIDATE_IP) !== false) {
            return [];
        }

        $addresses = @gethostbynamel($host);

        return is_array($addresses) ? array_values(array_unique($addresses)) : [];
    }
}
