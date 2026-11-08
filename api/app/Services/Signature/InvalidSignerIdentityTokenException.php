<?php

declare(strict_types=1);

namespace App\Services\Signature;

use RuntimeException;

/**
 * Thrown when a signer-identity verification token is malformed, fails its
 * signature check, has expired, or does not match the expected form/email.
 */
class InvalidSignerIdentityTokenException extends RuntimeException
{
}
