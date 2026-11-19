<?php

namespace App\Integrations\Google\Sheets;

use Google\Service\Sheets;
use Google\Service\Sheets\AppendCellsRequest;
use Google\Service\Sheets\BatchUpdateSpreadsheetRequest;
use Google\Service\Sheets\CellData;
use Google\Service\Sheets\ExtendedValue;
use Google\Service\Sheets\GridRange;
use Google\Service\Sheets\Request as SheetsRequest;
use Google\Service\Sheets\RowData;
use Google\Service\Sheets\Table;
use Google\Service\Sheets\UpdateTableRequest;
use Google\Service\Sheets\Spreadsheet;
use Illuminate\Support\Facades\Cache;

/**
 * Writes a submission into a tab's *table*, when the owner has made one.
 *
 * "Convert to table" turns a range into a first-class object with a fixed
 * border, banding, per-column types, its own filter and optionally a footer.
 * `values.append` knows nothing about that object: it finds the last row
 * carrying data and writes after it, which lands one row *below* the table.
 * The answers are in the sheet, but the table an owner reads looks empty and
 * its own filters and summaries ignore every submission — which is what gets
 * reported as "the responses stopped arriving".
 *
 * Google has a purpose-built primitive for this. `appendCells` addressed by
 * `tableId` appends "only to the table body", so Google decides where the row
 * goes: inside the border, above a footer, under the banding, with each column's
 * type applied. That is a single atomic batchUpdate, which matters more than it
 * looks:
 *
 * - **No read-modify-write.** Growing the table's range after appending would
 *   have to read the current bottom edge first, and two submissions racing on
 *   that read can write back a smaller edge than the sheet already needs —
 *   leaving a row outside the border with nothing scheduled to notice.
 * - **Footers survive.** Widening a range over a row appended *under* a footer
 *   would turn the footer into a body row and the submission into the footer.
 * - **One call, not three.** Append, read, then update range is three round
 *   trips against a 60-writes-per-minute-per-user quota.
 *
 * Discovery and widening happen before the authoritative append. Failures at
 * that stage leave the delivery waiting; they must not send rows outside a
 * table. Only a confirmed absence of a response table permits range append.
 */
class TableWriter
{
    public ?string $resolvedSheetTitle = null;

    public function __construct(private Sheets $driver, private ?Spreadsheet $snapshot = null)
    {
    }

    /**
     * Append rows into the tab's table.
     *
     * @param  list<list<string|int|float|null>> $rows the batch, each row already ordered to match the headers
     * @return bool                         whether the rows were written — false means the caller still owns them
     */
    public function write(string $spreadsheetId, string $sheetTitle, ?int $sheetId, array $rows, ?callable $onResolved = null): bool
    {
        if ($rows === []) {
            return true;
        }

        $table = $this->usableTable($spreadsheetId, $sheetTitle, $sheetId, count($rows[0]));

        if ($onResolved !== null) {
            $onResolved($this->resolvedSheetTitle);
        }

        if ($table === null) {
            return false;
        }

        // Past this point a failure is a failed write, not a failed
        // optimisation. It is allowed to propagate, and typed so the caller's
        // retry leaves it alone: falling back to `values.append`, or re-running
        // the write, would append the same answers a second time whenever the
        // request actually landed and only the response was lost.
        try {
            $this->appendCells($spreadsheetId, $table, $rows);
        } catch (\Throwable $e) {
            throw TableRowWriteFailed::from($e);
        }

        return true;
    }

    /**
     * The table rows should be written into, or null to use the ordinary path.
     *
     * A null result means this tab was inspected and has no response table.
     * Inspection failures are distinct: an unknown layout cannot safely choose
     * between table and range append.
     */
    private function usableTable(string $spreadsheetId, string $sheetTitle, ?int $sheetId, int $width): ?Table
    {
        try {
            [$sheet, $table] = $this->tableOverHeaderRow($spreadsheetId, $sheetTitle, $sheetId);

            if ($sheet === null) {
                throw new SheetsPreparationFailed(
                    'The selected spreadsheet tab is missing. No rows were sent.',
                    'destination_missing'
                );
            }

            $this->resolvedSheetTitle = (string) $sheet->getProperties()->getTitle();

            if ($table === null) {
                return null;
            }

            return $this->widened($spreadsheetId, (int) $sheet->getProperties()->getSheetId(), $table, $width);
        } catch (SheetsPreparationFailed $e) {
            throw $e;
        } catch (\Throwable $e) {
            throw new SheetsPreparationFailed(
                'Could not inspect the selected spreadsheet tab. No rows were sent. ' . $e->getMessage(),
                previous: $e
            );
        }
    }

    /**
     * The table our rows belong in, if there is one.
     *
     * A tab can hold several tables, and only the one anchored at A1 describes
     * the header row this integration maintains. Widening or writing into any
     * other would be reshaping a part of the sheet Formy has no business
     * touching — an owner's summary table parked beside the responses is a
     * perfectly ordinary thing to find.
     *
     * @return array{0: ?\Google\Service\Sheets\Sheet, 1: ?Table}
     */
    private function tableOverHeaderRow(string $spreadsheetId, string $sheetTitle, ?int $sheetId): array
    {
        $spreadsheet = $this->snapshot ?? $this->driver->spreadsheets->get($spreadsheetId, [
            'fields' => 'sheets(properties(sheetId,title),tables(tableId,range))',
        ]);

        $sheet = self::locate($spreadsheet->getSheets() ?? [], $sheetTitle, $sheetId);

        if ($sheet === null) {
            return [null, null];
        }

        foreach ($sheet->getTables() ?? [] as $table) {
            $range = $table->getRange();

            if ($range === null) {
                continue;
            }

            // Google omits an index whose value is 0, so "absent" and "row 1" /
            // "column A" are the same answer. Casting null to int says that
            // once rather than at four call sites.
            if ((int) $range->getStartRowIndex() !== 0 || (int) $range->getStartColumnIndex() !== 0) {
                continue;
            }

            return [$sheet, $table];
        }

        return [$sheet, null];
    }

    /**
     * Make sure the table is at least as wide as the row about to be written.
     *
     * A field added to the form after the table was drawn widens the header row
     * but not the table, and appending a row wider than the body it is going
     * into is not something to find out about mid-write. So the border is
     * widened first, while failing still costs nothing.
     *
     * Failure leaves the response waiting rather than dropping answers or
     * silently placing them outside the table.
     */
    private function widened(string $spreadsheetId, int $sheetId, Table $table, int $width): Table
    {
        $range = $table->getRange();
        $currentWidth = (int) $range->getEndColumnIndex();

        if ($currentWidth >= $width) {
            return $table;
        }

        // Two submissions can need different widths. Re-read under a shared
        // lock so the later writer never shrinks an extent the first grew.
        return Cache::lock('google-sheets-table-width-' . md5($spreadsheetId . ':' . $table->getTableId()), 90)
            ->block(15, function () use ($spreadsheetId, $sheetId, $table, $width): Table {
                $this->snapshot = null;
                [$sheet, $current] = $this->tableOverHeaderRow($spreadsheetId, $this->resolvedSheetTitle ?? '', $sheetId);
                if ($sheet === null || $current === null || $current->getTableId() !== $table->getTableId()) {
                    throw new SheetsPreparationFailed(
                        'The table changed while preparing this response. No rows were sent.',
                        'destination_not_ready'
                    );
                }
                $this->resolvedSheetTitle = (string) $sheet->getProperties()->getTitle();
                if ((int) $current->getRange()->getEndColumnIndex() >= $width) {
                    return $current;
                }

                $this->resizeWidth($spreadsheetId, $sheetId, $current, $width);

                return $current;
            });
    }

    private function resizeWidth(string $spreadsheetId, int $sheetId, Table $table, int $width): void
    {
        $this->driver->spreadsheets->batchUpdate(
                $spreadsheetId,
                new BatchUpdateSpreadsheetRequest([
                    'requests' => [
                        new SheetsRequest([
                            'updateTable' => new UpdateTableRequest([
                                // Only the extent moves. Naming the field keeps
                                // banding, column types and the table's own
                                // name as the owner set them.
                                'fields' => 'range.endColumnIndex',
                                'table' => new Table([
                                    'tableId' => $table->getTableId(),
                                    'range' => new GridRange([
                                        'sheetId' => $sheetId,
                                        'endColumnIndex' => $width,
                                    ]),
                                ]),
                            ]),
                        ]),
                    ],
                ])
        );

    }

    /**
     * Rows are written as literal values, never as formulas or dates.
     *
     * `userEnteredValue` is the batchUpdate equivalent of the RAW input option
     * the append path uses, and keeping them equivalent is the point: the same
     * answer must land as the same cell whichever path carried it. So a value
     * the row builder resolved to a number becomes `numberValue`, and
     * everything else becomes `stringValue` — an answer that happens to begin
     * with `=` or read like a date is stored as the respondent typed it. There
     * is no path here that produces a formula.
     *
     * @param  list<list<string|int|float|null>> $rows
     */
    private function appendCells(string $spreadsheetId, Table $table, array $rows): void
    {
        $rowData = array_map(
            fn (array $values) => new RowData([
                'values' => array_map(
                    fn ($value) => new CellData($value === null ? [] : [
                        'userEnteredValue' => self::cellValue($value),
                    ]),
                    array_values($values)
                ),
            ]),
            array_values($rows)
        );

        $this->driver->spreadsheets->batchUpdate(
            $spreadsheetId,
            new BatchUpdateSpreadsheetRequest([
                'requests' => [
                    new SheetsRequest([
                        'appendCells' => new AppendCellsRequest([
                            // Takes precedence over sheetId, and confines the
                            // write to the table body.
                            'tableId' => $table->getTableId(),
                            'fields' => 'userEnteredValue',
                            // One request for the whole batch. Google applies it
                            // atomically, which is what makes a response that
                            // becomes three rows either fully written or not
                            // written at all.
                            'rows' => $rowData,
                        ]),
                    ]),
                ],
            ])
        );
    }

    /**
     * One cell, typed the way the append path types it.
     *
     * Deciding *here* on the PHP type rather than re-examining the text is what
     * keeps the two write paths honest: the row builder has already ruled on
     * which answers are quantities, so a table cannot disagree with a plain
     * range about whether a given amount is a number.
     */
    private static function cellValue(mixed $value): ExtendedValue
    {
        if (is_int($value) || is_float($value)) {
            return new ExtendedValue(['numberValue' => $value]);
        }

        return new ExtendedValue(['stringValue' => (string) $value]);
    }

    /**
     * Resolve the tab rows are written to, exactly the way the write range
     * does: by title when the integration has one, and otherwise the first tab.
     *
     * The gid is deliberately not consulted. `buildRange()` emits an
     * *unqualified* range for a destination saved before titles were stored,
     * and Google resolves that to the first tab whatever the stored gid says.
     * Resolving by gid here instead would find a table on a tab the integration
     * has never written to — and, since the row is addressed by that table's
     * id, would then file the submission there.
     *
     * @param  list<\Google\Service\Sheets\Sheet> $sheets
     */
    private static function locate(array $sheets, string $sheetTitle, ?int $sheetId): ?\Google\Service\Sheets\Sheet
    {
        if ($sheetId === null && $sheetTitle === '') {
            return $sheets[0] ?? null;
        }

        foreach ($sheets as $sheet) {
            if ($sheetId !== null
                ? (int) $sheet->getProperties()->getSheetId() === $sheetId
                : (string) $sheet->getProperties()->getTitle() === $sheetTitle) {
                return $sheet;
            }
        }

        return null;
    }

}
