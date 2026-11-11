<?php

namespace App\Service\Observability;

use RuntimeException;

/**
 * The Sentry-facing stand-in for a failed automation delivery.
 *
 * Raised only by {@see AutomationDeliveryReporter}, so its message can be
 * written for Sentry: the platform, the failure kind and a reason with every URL
 * cut down to its host. The transport exception it replaces can quote the
 * webhook URL, which is a credential.
 */
final class AutomationDeliveryFailed extends RuntimeException
{
}
