<?php

namespace App\Service\Templates;

use RuntimeException;

/**
 * The Sentry-facing finding of {@see UpstreamClaimEdits::report()}: after a
 * catalog refresh, an upstream template record that no longer matches Formy's
 * claim edits as expected, or that still carries a reading they remove.
 */
final class UpstreamClaimsDrifted extends RuntimeException
{
}
