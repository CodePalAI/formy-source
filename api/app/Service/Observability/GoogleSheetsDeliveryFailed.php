<?php

namespace App\Service\Observability;

use RuntimeException;

/**
 * The Sentry-facing stand-in for a response whose row did not reach Google
 * Sheets.
 *
 * Raised only by GoogleSheetsIntegration::reportFailure(), so its message can
 * be written for Sentry: the failure kind and the reason the owner's history
 * already shows, with every URL cut down to its host. The exception it replaces
 * stays out of the event, along with anything chained to it.
 */
final class GoogleSheetsDeliveryFailed extends RuntimeException
{
}
