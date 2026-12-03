<?php

namespace App\Integrations\Google\Sheets;

/**
 * A row addressed at a table failed on the way out, and must not be re-sent.
 *
 * The submission path retries once after re-reading a renamed tab, because a
 * range is addressed by tab title and a rename leaves it unparseable. A write
 * into a table is addressed by table id instead, which a rename does not touch
 * — so a rename can never be the reason one of these failed, and replaying it
 * could only append the answers a second time in the case that matters: the
 * request landed and the response was lost.
 *
 * Carrying that distinction in the type keeps the retry rule where it is read,
 * rather than leaving it to be inferred from the message Google happened to
 * send.
 */
class TableRowWriteFailed extends \Exception
{
    public static function from(\Throwable $previous): self
    {
        return new self($previous->getMessage(), (int) $previous->getCode(), $previous);
    }
}
