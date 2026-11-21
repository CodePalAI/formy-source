<?php

namespace App\Integrations\Handlers;

use RuntimeException;

/**
 * An email notification held back by the new-account risk limit
 * (EmailIntegration::riskLimitReached): a workspace whose owners all signed up
 * in the last three days, past the submission threshold, asking to email an
 * address outside its own verified members.
 *
 * Its own type so the run is reported as the expected, rate-limited state it
 * is (EmailIntegration::reportFailure) rather than as an error per submission.
 */
final class EmailRiskLimitReached extends RuntimeException
{
}
