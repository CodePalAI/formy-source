<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use RuntimeException;

/**
 * A signed response whose answers were changed after they were signed.
 *
 * Every seal on it still holds - the signing evidence, a revision's form
 * snapshot, a signing round's chain - and they name answers that are no longer
 * the stored ones, so no PDF of the changed answers may be presented as
 * signed. Evidence from before seals existed is read the same way. Unlike a
 * broken seal this is a state the product allows: an owner's or respondent's
 * edit keeps the original evidence, which then stops covering the answers
 * (SignatureEvidenceVerifier reports `document_integrity: failed`), and a
 * correction waits for the next round's signatures. It is answered for what
 * it is, never retried as if a render had broken.
 */
final class SignedResponseAmendedException extends RuntimeException
{
    public function __construct()
    {
        parent::__construct('Cannot generate a signed PDF: the answers were changed after they were signed.');
    }
}
