<?php

namespace App\Integrations\OAuth\Apple;

use RuntimeException;

/**
 * A Sign in with Apple credential is missing or unusable. The message names
 * the environment variable to fix and never carries its value.
 */
final class AppleSignInNotConfigured extends RuntimeException
{
}
