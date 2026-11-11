<?php

namespace Tests\Helpers;

use App\Models\Mcp\McpAccessToken;
use Carbon\CarbonImmutable;

/** The same persisted OAuth token and instant, represented in another timezone. */
final class McpOffsetAccessToken extends McpAccessToken
{
    public function getExpiresAtAttribute(mixed $value): CarbonImmutable
    {
        return CarbonImmutable::parse($value, 'UTC')->setTimezone('Asia/Jerusalem');
    }
}
