<?php

namespace App\Integrations\Data;

/**
 * Where a Google Sheets integration writes, as chosen by the owner.
 *
 * Destination used to be implicit: connecting the integration always created a
 * brand new spreadsheet, so a form could never write into one that already
 * existed — including one Formy had created for a *different* form. Two forms
 * feeding one sheet was therefore impossible.
 *
 * The choice is expressed as a mode plus, for `existing`, the spreadsheet and
 * the tab inside it. A null `sheet_id` in `existing` mode means "add a new tab
 * to that spreadsheet", which is the safe default the UI recommends: separate
 * tabs cannot interleave two forms' columns.
 */
final class SpreadsheetTarget
{
    public const MODE_NEW = 'new';
    public const MODE_EXISTING = 'existing';

    public const MODES = [self::MODE_NEW, self::MODE_EXISTING];

    /**
     * How many rows one response becomes.
     *
     * Kept beside the destination because the owner picks both at the same
     * moment and neither can change afterwards: a sheet whose earlier rows are
     * one-per-response cannot start receiving one-per-entry rows without its
     * history becoming unreadable.
     */
    public const ROW_MODE_SUBMISSION = 'submission';
    public const ROW_MODE_ITEMS = 'items';

    public const ROW_MODES = [self::ROW_MODE_SUBMISSION, self::ROW_MODE_ITEMS];

    public const ITEM_HEADER_QUALIFIED = 'qualified';
    public const ITEM_HEADER_FIELD = 'field';
    public const ITEM_HEADER_STYLES = [self::ITEM_HEADER_QUALIFIED, self::ITEM_HEADER_FIELD];

    /**
     * Read a stored row mode, defaulting to one row per response.
     *
     * Every connection made before this existed has no such key, and every one
     * of them writes one row per response. Anything unrecognised resolves the
     * same way: a connection that cannot be read as item mode must not start
     * behaving like it.
     */
    public static function readRowMode(mixed $value): string
    {
        return is_string($value) && in_array($value, self::ROW_MODES, true)
            ? $value
            : self::ROW_MODE_SUBMISSION;
    }

    public function __construct(
        public readonly string $mode = self::MODE_NEW,
        public readonly ?string $spreadsheetId = null,
        public readonly ?int $sheetId = null,
    ) {
    }

    /**
     * @param array<string, mixed> $data
     */
    public static function fromIntegrationData(array $data): self
    {
        $mode = $data['mode'] ?? null;
        $spreadsheetId = $data['spreadsheet_id'] ?? null;

        // Rows written before destinations existed carry a spreadsheet id and
        // no mode. They are an existing spreadsheet by any reasonable reading,
        // but re-deriving that here is what keeps a legacy row from being
        // treated as a request to create a second one.
        if (!is_string($mode) || !in_array($mode, self::MODES, true)) {
            $mode = is_string($spreadsheetId) && $spreadsheetId !== ''
                ? self::MODE_EXISTING
                : self::MODE_NEW;
        }

        $sheetId = $data['sheet_id'] ?? null;

        return new self(
            mode: $mode,
            spreadsheetId: is_string($spreadsheetId) && $spreadsheetId !== '' ? $spreadsheetId : null,
            sheetId: is_numeric($sheetId) ? (int) $sheetId : null,
        );
    }

    public function isExisting(): bool
    {
        return $this->mode === self::MODE_EXISTING && $this->spreadsheetId !== null;
    }
}
