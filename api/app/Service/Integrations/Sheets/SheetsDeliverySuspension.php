<?php

namespace App\Service\Integrations\Sheets;

/**
 * The operational stop switch for writing to customers' spreadsheets.
 *
 * Deliberately separate from the authoring switch. Turning off authoring stops
 * new groups being built and leaves every published form working; this stops
 * Formy calling Google at all, and is the lever for a Google incident, a
 * credential rotation, or a bad deploy caught in the act.
 *
 * The important half is what it does *not* do. A suspended delivery is not
 * failed, not skipped and not marked delivered — it stays `pending`, keeps its
 * frozen answers, and is picked up by the recovery sweep as soon as the switch
 * goes back on. An operator reaching for this is trying to prevent bad writes,
 * not to throw away the responses that arrive during the incident, and a
 * switch that loses them is one nobody will dare use during the incident it
 * exists for.
 */
class SheetsDeliverySuspension
{
    public static function active(): bool
    {
        return (bool) config('formy.sheets_item_rows.delivery_suspended', false);
    }
}
