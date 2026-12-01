<?php

namespace App\Service\Mcp\Transport;

use Laravel\Mcp\Server\Contracts\Method;

/**
 * Bound by the authorized operation adapter, never by transport alone.
 * Implementations must enforce grants, canonical input/output contracts and
 * safe projections before returning SDK responses or beginning a stream.
 * Read original arguments through McpRequestValidator::toolArguments(), not
 * the SDK's associative params or globally transformed Laravel input.
 */
interface McpToolCallHandler extends Method
{
}
