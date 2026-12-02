<?php

namespace App\Service\Forms;

/**
 * How many rows one response becomes in an export.
 *
 * Named rather than passed around as a bare string because the same choice
 * exists on a spreadsheet connection, and the two have to stay recognisably
 * the same thing. An owner who splits their Google Sheet by budget line and
 * then downloads a CSV that is laid out differently has to reconcile two
 * reports that disagree about what a row is.
 *
 * The default is, and stays, one row per response — that is what every export
 * has always produced, and the file an owner already has scripts and pivot
 * tables pointed at.
 */
final class SubmissionExportRowMode
{
    public const RESPONSES = 'responses';
    public const ITEMS = 'items';

    /**
     * The group an export splits rows by, or null for one row per response.
     *
     * Reads a request payload leniently on purpose: an older client that knows
     * nothing about row modes sends neither key, and must keep getting the
     * export it always got.
     *
     * @param  array<string, mixed>  $input
     */
    public static function groupFrom(array $input): ?string
    {
        if (($input['row_mode'] ?? self::RESPONSES) !== self::ITEMS) {
            return null;
        }

        $groupId = $input['repeater_field_id'] ?? null;

        return is_string($groupId) && $groupId !== '' ? $groupId : null;
    }
}
