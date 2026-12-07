<?php

namespace App\Service\Morning;

/**
 * What a reconciliation attempt established.
 *
 * Deliberately not a boolean. "We found the document" and "we looked and found
 * nothing" are different facts with different remedies, and neither of them is
 * ever "so issue it again".
 */
enum MorningReconciliationOutcome: string
{
    /** Exactly one document matched. The row is now `succeeded`. */
    case RESOLVED = 'resolved';

    /**
     * The search returned nothing that matched. This is *not* proof that no
     * document exists — the sandbox spike has not established that the search
     * is exhaustive — so the row stays uncertain and a human confirms with
     * Morning support.
     */
    case NO_MATCH = 'no_match';

    /** More than one document carries this reference. Needs a human. */
    case MULTIPLE_MATCHES = 'multiple_matches';

    /** The provider could not be reached. Try again later; nothing changed. */
    case UNAVAILABLE = 'unavailable';

    /** The row is not in a state that can be reconciled. */
    case NOT_APPLICABLE = 'not_applicable';

    public function isResolved(): bool
    {
        return $this === self::RESOLVED;
    }

    /** Whether running reconciliation again could plausibly help. */
    public function isRepeatable(): bool
    {
        return in_array($this, [self::NO_MATCH, self::UNAVAILABLE], true);
    }
}
