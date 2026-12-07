<?php

namespace App\Service\Mcp\Auth;

use RuntimeException;

/** Retry discovery only; no domain callback has run. */
final class McpAuthorityChanged extends RuntimeException
{
}
