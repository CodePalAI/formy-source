<?php

namespace App\Service\Morning;

/**
 * The result of looking a customer up in Morning.
 *
 * The ambiguous case is the interesting one. Morning's client search is not
 * documented as an exact-match query, so "several records carry this email"
 * is a real possibility — and picking one of them would attach a document to
 * an arbitrary customer record and possibly overwrite the wrong contact
 * details. Formy refuses to guess: it issues with inline client details and
 * flags the issuance for review.
 */
enum MorningClientMatch: string
{
    /** No existing record; Formy created one. */
    case CREATED = 'created';

    /** Exactly one record matched; used as-is. */
    case MATCHED = 'matched';

    /** Exactly one record matched and empty fields were filled in. */
    case ENRICHED = 'enriched';

    /** Several records matched; none was touched. */
    case AMBIGUOUS = 'ambiguous';

    public function needsReview(): bool
    {
        return $this === self::AMBIGUOUS;
    }
}
