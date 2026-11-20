<?php

namespace App\Service\AI\Documents;

/**
 * A part of a document whose answer ran out of tokens before its list did.
 *
 * Carries what the answer finished, so the reading keeps it and resumes after
 * it instead of reading the part again from the top.
 */
final class CutOffPartException extends \RuntimeException
{
    /**
     * @param  array<string, mixed>  $answer  the answer as far as it went: the list's finished items, and every value that closed before the list
     * @param  list<array<string, mixed>>  $items  the list's finished items, in order
     */
    public function __construct(
        public readonly array $answer,
        public readonly array $items,
        \Throwable $previous,
    ) {
        parent::__construct($previous->getMessage(), 0, $previous);
    }
}
