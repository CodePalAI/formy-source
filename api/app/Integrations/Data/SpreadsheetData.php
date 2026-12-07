<?php

namespace App\Integrations\Data;

use Spatie\LaravelData\Data;

class SpreadsheetData extends Data
{
    public function __construct(
        public string $url = '',
        public string $spreadsheet_id = '',
        public ?array $columns = [],
        /**
         * Which tab inside the spreadsheet receives rows.
         *
         * Formy used to own the whole file, so "the first sheet" was an
         * adequate answer and ranges carried no sheet name at all. Once a
         * destination can be chosen, the tab has to be pinned explicitly —
         * otherwise every form pointed at one spreadsheet would pile into
         * whichever tab happened to be first.
         *
         * `sheet_id` is Google's stable gid; `sheet_name` is the title, cached
         * because A1 ranges are addressed by title rather than gid. Both stay
         * empty on rows created before destinations existed, which resolves to
         * the first tab and so preserves their behaviour exactly.
         */
        public ?int $sheet_id = null,
        public string $sheet_name = '',
        /**
         * `new` (Formy created the spreadsheet) or `existing` (the owner picked
         * one). Only consulted while setting the integration up; afterwards the
         * two are indistinguishable and the stored ids do the work.
         */
        public string $mode = SpreadsheetTarget::MODE_NEW,
        /**
         * Fingerprint of the fields and destination the header row was last
         * reconciled against.
         *
         * It avoids unnecessary header reconciliation. The live header row is
         * still checked before appending, because owners can move columns or
         * rename tabs without changing the form.
         */
        public ?string $columns_signature = null,
        /**
         * Set when the one-off attempt to add the submission-time column to a
         * spreadsheet that predates it was refused.
         *
         * The backfill only proceeds when it can prove it is purely additive,
         * and it proves that by reading row 1 — so without somewhere to record
         * "asked and answered", a sheet whose headers have drifted would pay
         * for that read on every submission for the rest of its life. The
         * column still arrives the next time the form itself changes, which is
         * a reconcile the owner caused.
         */
        public bool $timestamp_backfill_declined = false,
        /**
         * How many rows one response becomes.
         *
         * `submission` — one row per response, which is what every connection
         * did before this and what every legacy row still resolves to. `items`
         * — one row per entry in the chosen repeatable group, with the
         * response's shared answers repeated on each, so an invoice split
         * across three budget lines arrives as three rows that can be filtered
         * and summed per line.
         *
         * Chosen when the connection is created and immutable afterwards, like
         * the destination. Switching an established sheet between the two would
         * leave earlier rows under a column layout that no longer describes
         * them.
         */
        public string $row_mode = SpreadsheetTarget::ROW_MODE_SUBMISSION,
        /**
         * Which repeatable group drives the item rows, when `row_mode` is
         * `items`. Null in every other case.
         */
        public ?string $repeater_field_id = null,
        public string $item_header_style = SpreadsheetTarget::ITEM_HEADER_QUALIFIED,
        public bool $show_technical_columns = true,
        /** Last visibility explicitly applied by Formy; null leaves legacy sheets alone. */
        public ?bool $technical_columns_hidden = null,
        /** Absent on legacy connections; new connections are ready only after header setup succeeds. */
        public ?string $setup_status = null,
        public ?string $setup_error = null,
        public string $spreadsheet_name = '',
        public int $delivery_protocol = 1,
        public int $layout_generation = 1,
        public bool $technical_columns_removed = false,
        public array|object $column_ownership = [],
        public ?string $column_migration_state = null,
        public string $attachment_link_mode = 'formy',
        public ?int $drive_integration_id = null,
        public ?string $protocol_setup_state = null,
    ) {
    }

    /** Does one response become one row per entry rather than a single row? */
    public function writesItemRows(): bool
    {
        return $this->row_mode === SpreadsheetTarget::ROW_MODE_ITEMS && filled($this->repeater_field_id);
    }

    public static function isReady(mixed $data): bool
    {
        $data = (array) $data;

        return !empty($data['spreadsheet_id'])
            && array_key_exists('columns', $data)
            && (!isset($data['setup_status']) || $data['setup_status'] === 'ready');
    }
}
