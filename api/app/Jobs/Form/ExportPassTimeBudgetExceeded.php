<?php

namespace App\Jobs\Form;

use RuntimeException;

/**
 * A pass of a ZIP of PDFs ran out of its time budget before the worker's
 * timeout. Every PDF it rendered is already stored, so the export continues in
 * a fresh pass instead of failing.
 */
class ExportPassTimeBudgetExceeded extends RuntimeException
{
}
