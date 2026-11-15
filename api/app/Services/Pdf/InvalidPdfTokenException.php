<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use RuntimeException;

/**
 * Thrown by {@see PdfPayloadSigner::verify()} for any malformed, tampered,
 * or expired token. Catch at the route boundary and respond with HTTP 403
 * (or 401 if you prefer). The message is safe to log but should NOT be
 * surfaced to end users since it can leak which validation step failed.
 */
final class InvalidPdfTokenException extends RuntimeException
{
}
