<?php

namespace App\Service\Forms\FillLinks;

/** A recipient opened their personal fill link for the first time. */
final class FillLinkOpened
{
    public function __construct(public readonly string $fillLinkId)
    {
    }
}
