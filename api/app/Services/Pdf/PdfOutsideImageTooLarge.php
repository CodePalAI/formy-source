<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use RuntimeException;

/** Thrown while an outside image's headers arrive, to stop a download whose declared length is over the cap. */
final class PdfOutsideImageTooLarge extends RuntimeException
{
}
