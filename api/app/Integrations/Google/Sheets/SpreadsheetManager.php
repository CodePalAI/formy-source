<?php

namespace App\Integrations\Google\Sheets;

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Google;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Integrations\Sheets\SheetsProtocol;
use App\Service\Forms\FormSubmissionFormatter;
use App\Service\Forms\HtmlAnswers;
use App\Service\Forms\NumericAnswer;
use App\Service\Forms\RepeaterDisplay;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\SubmissionFilePathService;
use App\Service\Forms\SubmissionRowExpander;
use Carbon\Carbon;
use Google\Service\Sheets;
use Google\Model as GoogleModel;
use Google\Service\Exception as GoogleServiceException;
use Google\Service\Sheets\AddSheetRequest;
use Google\Service\Sheets\BatchUpdateSpreadsheetRequest;
use Google\Service\Sheets\BatchUpdateValuesRequest;
use Google\Service\Sheets\Request as SheetsRequest;
use Google\Service\Sheets\SheetProperties;
use Google\Service\Sheets\Spreadsheet;
use Google\Service\Sheets\ValueRange;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Exception\RequestException;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Sleep;
use Illuminate\Support\Str;

class SpreadsheetManager
{
    /**
     * Long enough to cover the widest section it protects — joining a form to a
     * spreadsheet, which is four Google round trips (read the file, add a tab,
     * read row 1, write row 1) — and short enough that a worker killed holding
     * it frees it without stranding the forms waiting behind it.
     */
    private const HEADER_LOCK_SECONDS = 90;
    private const HEADER_LOCK_WAIT_SECONDS = 15;

    /**
     * Waits before each repeat of a one-row write that failed before its
     * append: three retries backing off from one second, the shape of the SDK
     * retries GoogleOAuthClient gives every other Google call and SheetsTransport
     * takes away from Sheets.
     */
    private const PRE_APPEND_RETRY_DELAYS_MS = [1000, 2000, 4000];

    /**
     * No repeat starts later than this after the first attempt began.
     *
     * The write runs inline in the submission listener, alongside the form's
     * other integrations and inside the queue worker's timeout, so a Google
     * that is down rather than blinking, or requests that time out instead of
     * failing fast, must give up quickly rather than hold the rest back.
     */
    private const PRE_APPEND_RETRY_BUDGET_SECONDS = 15;

    /**
     * Owns the submission-time column the same way a form field owns its own.
     *
     * It has to be a stable id rather than a nameless column, because a column
     * with no owner is written as a blank on every row — the timestamp would be
     * a permanently empty header. Form field ids are UUIDs, so a hyphenated
     * word can never collide with one.
     */
    public const SUBMITTED_AT_COLUMN = 'formy-submitted-at';

    /**
     * Which response a row came from, and which entry within it.
     *
     * Item mode turns one response into several rows, and without these two a
     * sheet holding three ₪100 allocations is three rows that cannot be told
     * apart from three separate ₪100 invoices. The reference groups them; the
     * item number orders them and makes "the second budget line" a thing an
     * owner can point at.
     *
     * They are also the evidence a delivery whose outcome is unknown is
     * reconciled against, which is why they are owned columns with stable ids
     * rather than something derived from the answers.
     */
    public const RESPONSE_REF_COLUMN = 'formy-response-ref';
    public const ITEM_NUMBER_COLUMN = 'formy-item-number';

    /**
     * Prefix for a column that holds one field from inside a group.
     *
     * A child field id is unique inside its group but says nothing about which
     * group it came from, and a form may have several. Qualifying the id keeps
     * the column map readable, makes an item-mode column impossible to mistake
     * for a top-level answer, and cannot collide with a form field id, which is
     * always a bare UUID.
     */
    public const CHILD_COLUMN_PREFIX = 'repeater:';

    /**
     * Submissions are stored in UTC, but a sheet is read by a person. The same
     * timezone the backoffice reports in is used so a row never reads three
     * hours before the confirmation email that announced it.
     */
    private const DISPLAY_TIMEZONE = 'Asia/Jerusalem';

    protected Sheets $driver;
    protected SpreadsheetData $data;
    protected ?Spreadsheet $destinationSnapshot = null;
    private readonly ?int $oauthId;
    private bool $versionedProvisioning = false;
    private array $historicalColumnIds = [];
    private array $headerSnapshot = [];

    /**
     * Headers this run stopped filling, for the submission event to report.
     *
     * @var list<string>
     */
    protected array $releasedColumns = [];

    public function __construct(
        protected Google $google,
        protected FormIntegration $integration
    ) {
        $this->oauthId = $integration->oauth_id === null ? null : (int) $integration->oauth_id;
        $this->driver = new Sheets(SheetsTransport::client($google));

        $this->data = self::hydrate($this->integration);
    }

    /**
     * Read the stored destination back out of the integration.
     *
     * Rows predate every field added here, so each one is read defensively:
     * a missing `sheet_name` has to mean "the first tab" rather than blow up,
     * otherwise deploying this would break every integration already running.
     */
    private static function hydrate(FormIntegration $integration): SpreadsheetData
    {
        $raw = $integration->data;

        if (empty($raw)) {
            return new SpreadsheetData();
        }

        $raw = (array) $raw;

        return new SpreadsheetData(
            url: (string) ($raw['url'] ?? ''),
            spreadsheet_id: (string) ($raw['spreadsheet_id'] ?? ''),
            columns: array_map(
                fn ($column) => (array) $column,
                (array) ($raw['columns'] ?? [])
            ),
            sheet_id: isset($raw['sheet_id']) && is_numeric($raw['sheet_id']) ? (int) $raw['sheet_id'] : null,
            sheet_name: (string) ($raw['sheet_name'] ?? ''),
            mode: is_string($raw['mode'] ?? null) ? $raw['mode'] : SpreadsheetTarget::MODE_NEW,
            columns_signature: isset($raw['columns_signature']) && is_string($raw['columns_signature'])
                ? $raw['columns_signature']
                : null,
            timestamp_backfill_declined: (bool) ($raw['timestamp_backfill_declined'] ?? false),
            row_mode: SpreadsheetTarget::readRowMode($raw['row_mode'] ?? null),
            repeater_field_id: isset($raw['repeater_field_id']) && is_string($raw['repeater_field_id']) && $raw['repeater_field_id'] !== ''
                ? $raw['repeater_field_id']
                : null,
            item_header_style: ($raw['item_header_style'] ?? null) === SpreadsheetTarget::ITEM_HEADER_FIELD
                ? SpreadsheetTarget::ITEM_HEADER_FIELD
                : SpreadsheetTarget::ITEM_HEADER_QUALIFIED,
            show_technical_columns: (bool) ($raw['show_technical_columns'] ?? true),
            technical_columns_hidden: isset($raw['technical_columns_hidden']) ? (bool) $raw['technical_columns_hidden'] : null,
            setup_status: $raw['setup_status'] ?? null,
            setup_error: $raw['setup_error'] ?? null,
            spreadsheet_name: (string) ($raw['spreadsheet_name'] ?? ''),
            delivery_protocol: (int) ($raw['delivery_protocol'] ?? 1),
            layout_generation: (int) ($raw['layout_generation'] ?? 1),
            technical_columns_removed: (bool) ($raw['technical_columns_removed'] ?? false),
            column_ownership: (array) ($raw['column_ownership'] ?? []),
            column_migration_state: $raw['column_migration_state'] ?? null,
            attachment_link_mode: (string) ($raw['attachment_link_mode'] ?? 'formy'),
            drive_integration_id: isset($raw['drive_integration_id']) ? (int) $raw['drive_integration_id'] : null,
            protocol_setup_state: $raw['protocol_setup_state'] ?? null,
        );
    }

    public function get(string $id): Spreadsheet
    {
        return $this->driver
            ->spreadsheets
            ->get($id, [
                'fields' => 'spreadsheetId,spreadsheetUrl,properties(title),sheets(properties(sheetId,title,gridProperties(columnCount)),tables(tableId,range))',
            ]);
    }

    /**
     * Point this integration at wherever the owner chose.
     *
     * Setup is a single decision — create a file, or join one — so it resolves
     * in one place instead of being spread between the creation event and the
     * submission handler.
     */
    public function configure(SpreadsheetTarget $target, Form $form): static
    {
        $this->integration->refresh();
        if (SheetsProtocol::isV2($this->integration)) {
            SheetsProtocol::assertWriter($this->integration);
            if (\App\Service\Integrations\Sheets\SheetsAttachmentLinks::usesDrive($this->integration->data)) {
                if (!\App\Service\Integrations\Sheets\SheetsAttachmentLinks::available()) {
                    throw new SheetsPreparationFailed('Drive-linked Sheets setup is paused by this installation.', 'sheets_drive_disabled');
                }
                if ($this->integration->data->drive_source_needs_configuration ?? false) {
                    throw new SheetsPreparationFailed('Choose a Google Drive connection for this copied form before preparing its spreadsheet.', 'sheets_drive_source_required');
                }
            }
            $this->data = self::hydrate($this->integration);
            if ($this->data->spreadsheet_id === '' || !property_exists((object) $this->integration->data, 'columns')) {
                if (($this->integration->data->protocol_destination_state ?? null) === 'creating') {
                    throw new SheetsPreparationFailed('Google may already have created the destination. Review the connected Drive before reconnecting; no automatic creation retry was made.', 'sheets_setup_uncertain');
                }
                $this->versionedProvisioning = true;
                try {
                    $target->isExisting() ? $this->attach($target, $form) : $this->create($form);
                } finally {
                    $this->versionedProvisioning = false;
                }
                $this->integration->refresh();
            }
            app(\App\Service\Integrations\Sheets\SheetsReceiptWriter::class)->syncLayout($this->integration);

            return $this;
        }
        // Only the server can have written a column map. It also checkpoints
        // the selected/created tab before header setup, so retries resume that
        // exact destination without resetting ownership or creating another tab.
        if ($this->data->spreadsheet_id !== '' && property_exists((object) $this->integration->data, 'columns')) {
            Cache::lock($this->headerLockKey(), self::HEADER_LOCK_SECONDS)
                ->block(self::HEADER_LOCK_WAIT_SECONDS, fn () => $this->syncHeaders());

            return $this;
        }

        if ($target->isExisting()) {
            return $this->attach($target, $form);
        }

        // A spreadsheet this integration already created is not re-created. The
        // target is re-derived from stored data on every run, and it still says
        // "new" on a retry — so without this, a setup job retried after the
        // header sync failed would make a second file and abandon the first in
        // the customer's Drive.
        $this->create($form);

        return $this;
    }

    public function create(Form $form): Spreadsheet
    {
        $body = new Spreadsheet([
            'properties' => [
                'title' => $form->title
            ]
        ]);

        $this->startDestinationMutation();
        $spreadsheet = $this->driver->spreadsheets->create($body);

        $this->data->url = $spreadsheet->spreadsheetUrl;
        $this->data->spreadsheet_id = $spreadsheet->spreadsheetId;
        $this->data->spreadsheet_name = (string) ($spreadsheet->getProperties()?->getTitle() ?? $form->title);
        $this->data->columns = [];
        $this->data->mode = SpreadsheetTarget::MODE_NEW;
        $this->data->columns_signature = null;

        // A brand new spreadsheet has exactly one tab, but pinning it by gid
        // and title now is what keeps ranges addressed explicitly from the
        // first write — so adding tabs later never moves this form's rows.
        $firstSheet = Arr::first($spreadsheet->getSheets() ?? []);
        if ($firstSheet) {
            $this->data->sheet_id = (int) $firstSheet->getProperties()->getSheetId();
            $this->data->sheet_name = (string) $firstSheet->getProperties()->getTitle();
        }

        // Record the destination before touching the header row. Everything
        // below can fail on a Google call, and a spreadsheet that exists but
        // was never written down is one this integration would create again on
        // the next retry.
        $this->persist();

        if (!$this->versionedProvisioning) {
            $this->syncHeaders();
        }

        return $spreadsheet;
    }

    /**
     * Join a spreadsheet that already exists.
     *
     * A null `sheetId` asks for a fresh tab, which is the destination the UI
     * recommends: a tab of its own means this form's columns can never collide
     * with whatever is already in the file.
     */
    public function attach(SpreadsheetTarget $target, Form $form): static
    {
        // The whole join runs under the lock submissions use, not just the
        // header sync. Picking a tab name reads the spreadsheet's existing tabs
        // and then adds one, and two forms that share a title — the case this
        // feature invites — would otherwise both read the list without the
        // other's tab, compute the same name, and the loser would be rejected
        // by Google and left with no destination at all.
        $lock = Cache::lock(
            self::headerLockKeyFor($target->spreadsheetId ?? ''),
            self::HEADER_LOCK_SECONDS
        );

        try {
            return $lock->block(self::HEADER_LOCK_WAIT_SECONDS, fn () => $this->join($target, $form));
        } catch (LockTimeoutException) {
            // Another form is being joined to this same spreadsheet right now.
            // Going ahead anyway is precisely what this lock exists to prevent,
            // so the wait is taken again rather than worked around — and a
            // second failure is reported. Setup is the one moment someone is
            // watching: an integration that visibly failed to provision can be
            // added again, whereas a duplicated tab or a header row two forms
            // both rewrote is silent and cannot be undone.
            return $lock->block(self::HEADER_LOCK_WAIT_SECONDS, fn () => $this->join($target, $form));
        }
    }

    private function join(SpreadsheetTarget $target, Form $form): static
    {
        // Fetching first is the access check. `drive.file` only grants what the
        // app created, so a spreadsheet this account cannot reach fails here,
        // while the integration is being saved and someone is watching — not
        // silently on the first real submission.
        //
        // Google answers that check with an API error, and the setup handler
        // stores whatever message it catches as `setup_error` — which the
        // integration screen renders verbatim. Left untranslated, an owner who
        // picked a file we cannot open was shown a raw JSON error object. The
        // condition is ordinary and the owner can act on it, so it is stated in
        // the same vocabulary as every other preparation failure here.
        try {
            $spreadsheet = $this->get($target->spreadsheetId);
        } catch (\Google\Service\Exception $exception) {
            throw match ($exception->getCode()) {
                404 => new SheetsPreparationFailed(
                    'That spreadsheet could not be opened. It may have been deleted, or it was not chosen through the Google picker — Formy can only reach files it created or you selected there.',
                    'sheets_target_not_found',
                    $exception,
                ),
                403 => new SheetsPreparationFailed(
                    'The connected Google account is not allowed to open that spreadsheet. Ask its owner for edit access, or choose a different file.',
                    'sheets_target_forbidden',
                    $exception,
                ),
                default => $exception,
            };
        }

        $this->data->spreadsheet_id = $spreadsheet->spreadsheetId;
        $this->data->url = $spreadsheet->spreadsheetUrl;
        $this->data->spreadsheet_name = (string) ($spreadsheet->getProperties()?->getTitle() ?? '');
        $this->data->mode = SpreadsheetTarget::MODE_EXISTING;
        $this->data->columns = [];
        $this->data->columns_signature = null;

        if ($target->sheetId === null) {
            [$sheetId, $sheetName] = $this->addSheet($spreadsheet, $form->title);
        } else {
            [$sheetId, $sheetName] = $this->resolveSheet($spreadsheet, $target->sheetId);
        }

        $this->data->sheet_id = $sheetId;
        $this->data->sheet_name = $sheetName;

        // Record the tab before touching the header row. A tab that was added
        // to somebody else's spreadsheet but never written down would be added
        // again on the next retry, leaving "Form (2)", "Form (3)" behind in a
        // file other forms are using.
        $this->persist();

        if (!$this->versionedProvisioning) {
            $this->syncHeaders();
        }

        return $this;
    }

    /**
     * @return array{0: int, 1: string}
     */
    private function resolveSheet(Spreadsheet $spreadsheet, int $sheetId): array
    {
        foreach ($spreadsheet->getSheets() ?? [] as $sheet) {
            if ((int) $sheet->getProperties()->getSheetId() === $sheetId) {
                return [$sheetId, (string) $sheet->getProperties()->getTitle()];
            }
        }

        throw new SheetsPreparationFailed(
            'The selected tab no longer exists in this spreadsheet. No rows were sent.',
            'destination_missing'
        );
    }

    /**
     * @return array{0: int, 1: string}
     */
    private function addSheet(Spreadsheet $spreadsheet, string $desiredTitle): array
    {
        $existingTitles = array_map(
            fn ($sheet) => (string) $sheet->getProperties()->getTitle(),
            $spreadsheet->getSheets() ?? []
        );

        $title = self::uniqueSheetTitle($desiredTitle, $existingTitles);

        $this->startDestinationMutation();
        $response = $this->driver->spreadsheets->batchUpdate(
            $spreadsheet->spreadsheetId,
            new BatchUpdateSpreadsheetRequest([
                'requests' => [
                    new SheetsRequest([
                        'addSheet' => new AddSheetRequest([
                            'properties' => new SheetProperties(['title' => $title]),
                        ]),
                    ]),
                ],
            ])
        );

        $properties = Arr::first($response->getReplies() ?? [])?->getAddSheet()?->getProperties();

        if (!$properties) {
            throw new \Exception('Google did not return the sheet it just created');
        }

        return [(int) $properties->getSheetId(), (string) $properties->getTitle()];
    }

    /**
     * Google rejects a duplicate tab title outright, and a form title is not
     * unique — two forms named "הרשמה" pointed at one spreadsheet is exactly
     * the case this feature invites.
     *
     * @param list<string> $existingTitles
     */
    public static function uniqueSheetTitle(string $desiredTitle, array $existingTitles): string
    {
        // Google caps sheet titles at 100 characters and forbids the A1
        // metacharacters that would make a range ambiguous.
        $base = trim(preg_replace('/[\[\]:*?\/\\\\]/u', ' ', $desiredTitle) ?? '');
        $base = trim(preg_replace('/\s+/u', ' ', $base) ?? '');
        $base = $base === '' ? 'Form' : Str::limit($base, 90, '');

        $taken = array_map(fn ($title) => Str::lower(trim($title)), $existingTitles);

        if (!in_array(Str::lower($base), $taken, true)) {
            return $base;
        }

        for ($suffix = 2; $suffix <= 100; $suffix++) {
            $candidate = $base . ' (' . $suffix . ')';
            if (!in_array(Str::lower($candidate), $taken, true)) {
                return $candidate;
            }
        }

        return $base . ' ' . Str::random(6);
    }

    /**
     * The form's answerable fields, in form order.
     *
     * Kept separate from the full column list because this — and only this — is
     * what the header fingerprint is taken over. See `signature()`.
     *
     * @return list<array{id: string, name: string}>
     */
    private function answerFields(): array
    {
        $driving = $this->itemGroup();

        return collect($this->integration->form->properties ?? [])
            // Layout blocks carry no answer, so a column for them would only
            // ever be blank.
            ->reject(fn ($property) => Str::of($property['type'] ?? '')->startsWith('nf-'))
            ->flatMap(function ($property) use ($driving) {
                // The group driving the item rows is not one column holding a
                // flattened list; it is the columns the rows are made of. It
                // expands where the author put it, so the sheet reads in the
                // order they designed rather than with the amounts pushed to
                // the end.
                if ($driving !== null && (string) ($property['id'] ?? '') === (string) $driving['id']) {
                    return $this->childColumns($driving);
                }

                return [[
                    'id' => (string) $property['id'],
                    'name' => (string) ($property['name'] ?? ''),
                ]];
            })
            ->values()
            ->all();
    }

    /**
     * The group this connection splits responses by, or null.
     *
     * Null also covers a removed or invalid selected group. Setup and append
     * reject that state before changing headers or rows; it must never silently
     * turn an item connection into a one-row-per-response connection.
     *
     * @return array<string, mixed>|null
     */
    public function itemGroup(): ?array
    {
        if (!$this->data->writesItemRows()) {
            return null;
        }

        foreach ($this->integration->form->properties ?? [] as $property) {
            if (!RepeaterSchema::isRepeater($property)) {
                continue;
            }

            if ((string) ($property['id'] ?? '') === (string) $this->data->repeater_field_id) {
                return $property;
            }
        }

        return null;
    }

    /**
     * Does this connection actually write one row per entry right now?
     *
     * Distinct from the stored setting: a connection set to item mode whose
     * group has been deleted cannot expand anything, and must not be treated as
     * though it can.
     */
    public function writesItemRows(): bool
    {
        return $this->itemGroup() !== null;
    }

    /**
     * One column per field inside the driving group.
     *
     * Existing connections keep the group-qualified title. The optional short
     * style uses only the child name; formFields() disambiguates collisions.
     *
     * Only live children get a column. A child the author removed keeps its
     * existing column in the sheet (rows written under it stay readable) but
     * stops being filled, exactly as a deleted top-level field does.
     *
     * @param  array<string, mixed>  $group
     * @return list<array{id: string, name: string}>
     */
    private function childColumns(array $group): array
    {
        $groupName = trim((string) ($group['name'] ?? ''));
        $columns = [];

        foreach (RepeaterSchema::childFields($group) as $child) {
            $id = (string) ($child['id'] ?? '');
            if ($id === '') {
                continue;
            }

            $childName = trim((string) ($child['name'] ?? ''));

            $columns[] = [
                'id' => self::childColumnId((string) $group['id'], $id),
                'name' => $this->data->item_header_style === SpreadsheetTarget::ITEM_HEADER_FIELD
                    ? ($childName !== '' ? $childName : $id)
                    : ($groupName === '' || $childName === ''
                    ? ($childName === '' ? $groupName : $childName)
                    : $groupName . ': ' . $childName),
            ];
        }

        return $columns;
    }

    /** The column id a group's child field owns. */
    public static function childColumnId(string $groupId, string $childId): string
    {
        return self::CHILD_COLUMN_PREFIX . $groupId . ':' . $childId;
    }

    /**
     * The columns this form owns, in the order a fresh sheet should lay them
     * out: when the submission arrived, then the form's answerable fields.
     *
     * The timestamp leads because that is where a reader looks for it, and
     * because every spreadsheet exported from a form tool puts it there. On a
     * spreadsheet that already has columns it lands at the end instead —
     * reconciliation never reorders, since rows already written would end up
     * under the wrong headers.
     *
     * @return list<array{id: string, name: string}>
     */
    private function formFields(): array
    {
        $leading = [[
            'id' => self::SUBMITTED_AT_COLUMN,
            'name' => $this->submittedAtColumnName(),
        ]];

        // Item mode repeats every shared answer on each row, so without these
        // three ₪100 allocations from one invoice are indistinguishable from
        // three separate ₪100 invoices. They lead for the same reason the
        // timestamp does: that is where a reader looks for them.
        if ($this->writesItemRows() && !$this->data->technical_columns_removed) {
            $leading[] = [
                'id' => self::RESPONSE_REF_COLUMN,
                'name' => $this->columnName('response_ref_column'),
            ];
            $leading[] = [
                'id' => self::ITEM_NUMBER_COLUMN,
                'name' => $this->columnName('item_number_column'),
            ];
        }

        $fields = array_merge($leading, $this->answerFields());

        return $this->data->item_header_style === SpreadsheetTarget::ITEM_HEADER_FIELD && $this->writesItemRows()
            ? HeaderReconciler::uniqueNames($fields)
            : $fields;
    }

    /**
     * Titled in the language the form is answered in, so a Hebrew form does not
     * grow an English column. Matching the wording other form tools use is
     * deliberate: a sheet that already carries a hand-made column with this
     * title is adopted rather than duplicated.
     */
    private function submittedAtColumnName(): string
    {
        return $this->columnName('submitted_at_column');
    }

    /** A Formy-owned column's title, in the language the form is answered in. */
    private function columnName(string $key): string
    {
        $language = $this->integration->form->language ?? null;

        return (string) trans(
            'messages.integrations.google_sheets.' . $key,
            [],
            is_string($language) && $language !== '' ? $language : 'he'
        );
    }

    /**
     * Reconcile the stored column map against the form, optionally taking the
     * sheet's real header row into account.
     *
     * Deliberately free of side effects: it neither stores the result nor
     * saves it. The backfill has to be able to look at what reconciliation
     * would produce and then decline it, and a version that had already
     * written the answer down could only undo itself with a second save — so
     * a worker dying between the two would leave the integration claiming
     * columns that row 1 in Google knows nothing about.
     *
     * @param  list<string> $remoteHeaders
     * @return array
     */
    public function buildColumns(array $remoteHeaders = []): array
    {
        return HeaderReconciler::reconcile(
            $remoteHeaders,
            array_map(
                fn ($column) => [
                    'id' => isset($column['id']) && is_string($column['id']) ? $column['id'] : null,
                    'name' => (string) ($column['name'] ?? ''),
                    ...(isset($column['retired_id']) ? ['retired_id' => $column['retired_id']] : []),
                ],
                $this->data->columns ?? []
            ),
            $this->formFields(),
            $this->historicalColumnIds
        );
    }

    /**
     * Bring the sheet's header row in line with the form, additively.
     *
     * `$additiveOnly` is set by the one path that runs without the form having
     * changed — backfilling the submission-time column into a spreadsheet that
     * predates it. Reconciliation re-decides ownership of every column, so a
     * run nobody asked for could release a header its owner had retitled in
     * Google, blanking that column from then on and duplicating it at the end
     * of the row. Rather than predict when that will happen, the result is
     * computed and then checked: unless every column we owned before is still
     * ours at the same index, neither the sheet nor the stored column map is
     * touched.
     */
    public function syncHeaders(bool $additiveOnly = false): static
    {
        $this->assertLegacyLayoutWritable();
        if ($this->data->spreadsheet_id === '') {
            return $this;
        }

        $this->assertItemGroupExists();
        $this->ensureSheetResolved(true);

        $remoteHeaders = $this->readHeaderRow();
        $before = $this->data->columns ?? [];
        $this->assertTechnicalColumnsPresent($remoteHeaders, $before);

        $columns = $this->buildColumns($remoteHeaders);

        if ($additiveOnly && !self::isPurelyAdditive($before, $columns)) {
            // Recorded so this read is not repeated on every submission
            // forever. The column still arrives with the next real form change.
            $this->data->timestamp_backfill_declined = true;
            $this->persist();

            return $this;
        }

        $headers = array_map(fn ($column) => (string) ($column['name'] ?? ''), $columns);

        // Writing row 1 unconditionally is a wasted Google call on the common
        // path, and every avoidable write to somebody's spreadsheet is a chance
        // to damage it.
        if ($headers !== $remoteHeaders) {
            $this->setHeaders($this->data->spreadsheet_id, $headers, $remoteHeaders);
        }

        // Only once Google has accepted the header row, so a failed write
        // leaves the integration describing the sheet as it still is.
        $this->releasedColumns = $this->releasedColumns($before, $columns, $remoteHeaders);
        $this->data->columns = $columns;
        $this->data->columns_signature = $this->signature();
        $this->syncTechnicalColumnVisibility($before);
        if ($this->data->setup_status !== null) {
            $this->data->setup_status = 'ready';
            $this->data->setup_error = null;
        }
        $this->persist();

        return $this;
    }

    /**
     * Columns this integration used to fill and no longer does.
     *
     * Reconciliation lets go of a header whose text in Google matches neither
     * the name we recorded nor the field's current name, because the honest
     * reading of an unrecognised title is that the column now belongs to
     * someone else. The field is then re-appended at the end of the row and
     * the retitled column simply stops filling — correct, and completely
     * silent. Naming them lets the run that caused it say so.
     *
     * A column is also let go of when the field that owned it was deleted from
     * the form, and that one is not reported: nothing was renamed, row 1 is
     * untouched, and no new column appeared — telling the owner to go repair
     * their spreadsheet because they removed a question would be wrong on
     * every count. So only ids the form still has are considered.
     *
     * @param  list<array{id: ?string, name: string}> $before
     * @param  list<array{id: ?string, name: string}> $after
     * @return list<string>
     */
    private function releasedColumns(array $before, array $after, array $remoteHeaders): array
    {
        $current = array_column($this->formFields(), 'id');
        $released = [];

        foreach ($before as $index => $column) {
            $id = $column['id'] ?? null;

            $newIndex = array_search($id, array_column($after, 'id'), true);
            if ($id === null || $newIndex === $index
                || ($newIndex !== false && array_key_exists($newIndex, $remoteHeaders))) {
                continue;
            }

            if (!in_array($id, $current, true)) {
                continue;
            }

            $released[] = (string) ($column['name'] ?? '');
        }

        return array_values(array_filter($released, fn ($name) => $name !== ''));
    }

    /**
     * @return list<string>
     */
    public function releasedColumnNames(): array
    {
        return $this->releasedColumns;
    }

    /**
     * Whether reconciliation only appended, leaving every previously owned
     * column exactly where it was.
     *
     * @param  list<array{id: ?string, name: string}> $before
     * @param  list<array{id: ?string, name: string}> $after
     */
    private static function isPurelyAdditive(array $before, array $after): bool
    {
        foreach ($before as $index => $column) {
            $id = $column['id'] ?? null;

            if ($id === null) {
                continue;
            }

            if (($after[$index]['id'] ?? null) !== $id) {
                return false;
            }

            if (($after[$index]['name'] ?? null) !== ($column['name'] ?? null)) {
                return false;
            }
        }

        return true;
    }

    /**
     * Whether this integration is still missing the submission-time column.
     *
     * Only spreadsheets that already have a column map are candidates; a fresh
     * one gets the column laid out with everything else.
     */
    private function needsTimestampBackfill(): bool
    {
        if ($this->data->columns === [] || $this->data->timestamp_backfill_declined) {
            return false;
        }

        foreach ($this->data->columns ?? [] as $column) {
            if (($column['id'] ?? null) === self::SUBMITTED_AT_COLUMN) {
                return false;
            }
        }

        return true;
    }

    /**
     * Fill in the tab this integration writes to when the stored row does not
     * name one.
     *
     * Two rows land here. A row created before destinations existed has no tab
     * at all, and resolving the first one — once — upgrades it in place instead
     * of leaving every range unqualified. A row saved with a chosen `sheet_id`
     * but not yet provisioned has a gid and no title, and that one must be
     * resolved by gid: falling back to the first tab would quietly move the
     * form into whichever tab another form got to first, rewrite that tab's
     * header row, and overwrite the very field the owner chose.
     */
    protected function ensureSheetResolved(bool $refresh = false): void
    {
        if (!$refresh && $this->data->sheet_name !== '') {
            return;
        }

        $spreadsheet = $this->destinationSnapshot ??= $this->get($this->data->spreadsheet_id);
        $title = $spreadsheet->getProperties()?->getTitle();
        if (is_string($title) && $title !== '') {
            $this->data->spreadsheet_name = $title;
        }

        if ($this->data->sheet_id !== null) {
            [$sheetId, $sheetName] = $this->resolveSheet($spreadsheet, $this->data->sheet_id);

            $this->data->sheet_id = $sheetId;
            $this->data->sheet_name = $sheetName;

            return;
        }

        $firstSheet = Arr::first($spreadsheet->getSheets() ?? []);

        if (!$firstSheet) {
            throw new SheetsPreparationFailed('This spreadsheet has no available tab.', 'destination_missing');
        }

        $this->data->sheet_id = (int) $firstSheet->getProperties()->getSheetId();
        $this->data->sheet_name = (string) $firstSheet->getProperties()->getTitle();
    }

    /**
     * @return list<string>
     */
    protected function readHeaderRow(): array
    {
        $range = $this->data->sheet_name !== ''
            ? self::quoteSheetTitle($this->data->sheet_name) . '!1:1'
            : '1:1';

        $values = $this->driver
            ->spreadsheets_values
            ->get($this->data->spreadsheet_id, $range, ['valueRenderOption' => 'FORMULA'])
            ->getValues();

        return $this->headerSnapshot = array_map(fn ($value) => (string) $value, Arr::first($values ?? []) ?? []);
    }

    protected function setHeaders(string $id, array $headers, array $remoteHeaders = []): static
    {
        $this->assertLegacyLayoutWritable();
        $ranges = [];
        foreach ($headers as $index => $header) {
            if (array_key_exists($index, $remoteHeaders) && $remoteHeaders[$index] === $header) {
                continue;
            }
            $ranges[] = new ValueRange([
                'range' => self::quoteSheetTitle($this->data->sheet_name) . '!' . $this->getColumnLetter($index + 1) . '1',
                'values' => [[$header]],
            ]);
        }

        if ($ranges === []) {
            return $this;
        }

        $this->ensureColumnCapacity(count($headers));

        $body = new BatchUpdateValuesRequest([
            'valueInputOption' => 'RAW',
            'data' => $ranges,
        ]);

        $this->driver
            ->spreadsheets_values
            ->batchUpdate($id, $body);

        return $this;
    }

    /**
     * Widen the tab so a header row of `$needed` columns actually fits.
     *
     * A sheet is only as wide as its grid, and an owner who trimmed their tab
     * (or started from a narrow template) leaves it narrower than the form has
     * fields. Writing past the last column makes Google reject the *whole*
     * batch with "exceeds grid limits", which surfaces as
     * `SheetsPreparationFailed` and drops every row in the submission — the
     * connection reports a failure and the response is never delivered.
     *
     * The V2 writer already appends the missing columns before it writes
     * (`SheetsOwnedColumns`); this gives the legacy writer the same guarantee
     * rather than leaving it to fail on a spreadsheet shape the owner is
     * entitled to have.
     *
     * Growing the grid is additive: existing cells keep their position and
     * contents, so a tab that was already wide enough is never touched.
     */
    private function ensureColumnCapacity(int $needed): void
    {
        if ($needed <= 0 || $this->data->sheet_id === null || $this->data->spreadsheet_id === '') {
            return;
        }

        $snapshot = $this->destinationSnapshot ??= $this->get($this->data->spreadsheet_id);

        $properties = null;
        foreach ($snapshot->getSheets() ?? [] as $sheet) {
            if ((int) $sheet->getProperties()->getSheetId() === $this->data->sheet_id) {
                $properties = $sheet->getProperties();
                break;
            }
        }

        $current = (int) ($properties?->getGridProperties()?->getColumnCount() ?? 0);
        // A width we could not read is left for Google to judge: guessing here
        // would append columns to a tab that may not need them.
        if ($current <= 0 || $needed <= $current) {
            return;
        }

        $this->driver->spreadsheets->batchUpdate(
            $this->data->spreadsheet_id,
            new BatchUpdateSpreadsheetRequest(['requests' => [
                new SheetsRequest(['appendDimension' => [
                    'sheetId' => $this->data->sheet_id,
                    'dimension' => 'COLUMNS',
                    'length' => $needed - $current,
                ]]),
            ]])
        );

        // Keep the cached snapshot honest so a later write in the same run does
        // not append the same columns twice.
        $properties->getGridProperties()->setColumnCount($needed);
    }

    private function syncTechnicalColumnVisibility(array $previousColumns): void
    {
        if (!$this->writesItemRows() || $this->data->sheet_id === null || $this->data->technical_columns_removed) {
            return;
        }

        $hidden = !$this->data->show_technical_columns;
        if ($this->data->technical_columns_hidden === null && !$hidden) {
            return;
        }

        $requests = [];
        foreach ($this->data->columns ?? [] as $index => $column) {
            if (!in_array($column['id'] ?? null, [self::RESPONSE_REF_COLUMN, self::ITEM_NUMBER_COLUMN], true)) {
                continue;
            }
            if ($this->data->technical_columns_hidden === $hidden
                && ($previousColumns[$index]['id'] ?? null) === $column['id']) {
                continue;
            }
            $requests[] = new SheetsRequest(['updateDimensionProperties' => [
                'range' => [
                    'sheetId' => $this->data->sheet_id,
                    'dimension' => 'COLUMNS',
                    'startIndex' => $index,
                    'endIndex' => $index + 1,
                ],
                'properties' => ['hiddenByUser' => $hidden],
                'fields' => 'hiddenByUser',
            ]]);
        }
        if ($requests !== []) {
            $this->assertLegacyLayoutWritable();
            $this->driver->spreadsheets->batchUpdate(
                $this->data->spreadsheet_id,
                new BatchUpdateSpreadsheetRequest(['requests' => $requests])
            );
        }
        $this->data->technical_columns_hidden = $hidden;
    }

    private function assertLegacyLayoutWritable(): void
    {
        $current = FormIntegration::query()->find($this->integration->id);
        if ($current && $this->versionedProvisioning && SheetsProtocol::isV2($current)
            && ($current->data->protocol_setup_state ?? null) === 'pending'
            && empty((array) ($current->data->column_ownership ?? []))
            && !SheetsProtocol::fenced($current)) {
            SheetsProtocol::assertWriter($current);

            return;
        }
        if (!$current || SheetsProtocol::isV2($current) || SheetsProtocol::fenced($current)
            || \App\Service\Integrations\Sheets\SheetsAttachmentLinks::usesDrive($current->data)) {
            throw new SheetsPreparationFailed('The legacy column writer cannot change this destination.', 'sheets_protocol_unavailable');
        }
    }

    private function startDestinationMutation(): void
    {
        if (!$this->versionedProvisioning) {
            return;
        }
        DB::transaction(function (): void {
            $current = FormIntegration::query()->whereKey($this->integration->id)->lockForUpdate()->firstOrFail();
            SheetsProtocol::assertWriter($current);
            if (($current->data->protocol_destination_state ?? null) === 'creating') {
                throw new SheetsPreparationFailed('Destination creation already has a possible sender. It was not repeated.', 'sheets_setup_uncertain');
            }
            $current->update(['data' => array_merge((array) $current->data, [
                'protocol_destination_state' => 'creating',
                'protocol_new_tab' => true,
            ])]);
            $this->integration->setRawAttributes($current->getAttributes(), true);
        });
    }

    /**
     * Every row this response becomes, in the order they should be appended.
     *
     * A per-response connection returns exactly one row and nothing about it
     * changes. An item-row connection returns one row per entry in its group:
     * the shared answers repeated on each, the entry's own values in the group
     * columns, and a reference plus an item number so a group of rows can be
     * recognised as one response — by an owner reading the sheet, and by a
     * recheck that has to decide whether a timed-out append actually landed.
     *
     * A response with no entries still becomes one row. Writing nothing would
     * make it invisible in the only place its owner is looking, and they would
     * find out from a total that came up short rather than from anything
     * pointing at the response.
     *
     * @param  array<string, mixed>  $submissionData
     * @return list<list<string|int|float|null>>
     */
    public function buildRows(array $submissionData, string $responseRef): array
    {
        $this->assertItemGroupExists();
        $group = $this->itemGroup();

        if ($group === null) {
            return [$this->buildRow($submissionData)];
        }

        $formatter = (new FormSubmissionFormatter($this->integration->form, $submissionData))
            ->useSignedUrlForFiles()->showHiddenFields()->outputStringsOnly();

        // A cell is text: a rich-text answer goes in as its words, not its HTML.
        $fields = HtmlAnswers::asText($formatter->getFieldsWithValue());
        $submittedAt = $this->submittedAt($submissionData);
        $children = $this->childDefinitions($group);
        $entries = RepeaterDisplay::normalize((array) ($submissionData[(string) $group['id']] ?? []));
        $groupId = (string) $group['id'];

        foreach ($entries as $entry) {
            foreach ($entry as $childId => $value) {
                if (!isset($children[$childId]) && SheetValue::asText($value) !== '') {
                    throw new SheetsPreparationFailed(
                        'A field with saved item answers was removed from the list. Restore the field or export the saved response; no rows were sent.',
                        'repeater_fields_changed'
                    );
                }
            }
        }

        $rows = [];

        foreach (range(1, SubmissionRowExpander::rowCount($submissionData, $groupId)) as $itemNumber) {
            $entry = $entries[$itemNumber - 1] ?? [];

            $rows[] = collect($this->data->columns)
                ->map(function (array $column) use ($fields, $submittedAt, $responseRef, $itemNumber, $entry, $children, $groupId) {
                    $id = $column['id'] ?? null;

                    // Columns Formy does not own stay blank, exactly as they do
                    // on the single-row path.
                    if ($id === null) {
                        return null;
                    }

                    if ($id === self::RESPONSE_REF_COLUMN) {
                        return $responseRef;
                    }

                    if ($id === self::ITEM_NUMBER_COLUMN) {
                        // A real number, so an owner can sort and filter by it.
                        return $itemNumber;
                    }

                    if ($id === self::SUBMITTED_AT_COLUMN) {
                        return $submittedAt;
                    }

                    $childId = self::childIdFromColumn((string) $id, $groupId);

                    if ($childId !== null) {
                        return $this->childCell($entry[$childId] ?? null, $children[$childId] ?? null);
                    }

                    $field = Arr::first($fields, fn ($field) => $field['id'] === $id);

                    if (!$field) {
                        return '';
                    }

                    // Repeated on every row of this response, and typed exactly
                    // as it would be on a single row — an invoice total that is
                    // a number in a one-row sheet cannot be text in a
                    // three-row one, or the owner's totals stop agreeing with
                    // each other.
                    return NumericAnswer::value($field['type'] ?? null, $field['value']) ?? $field['value'];
                })
                ->toArray();
        }

        return $rows;
    }

    /** Use the schema accepted with this response, never today's field paths. */
    public function frozenRows(SheetsSubmissionDelivery $delivery): array
    {
        $schema = $delivery->payload['schema'] ?? null;
        $answers = $delivery->frozenAnswers();
        if (!is_array($schema) || !is_array($schema['properties'] ?? null)
            || !is_array($schema['removed_properties'] ?? []) || $answers === null) {
            throw new SheetsPreparationFailed('This saved response has no compatible schema snapshot. It was not resent.', 'legacy_payload_unprojectable');
        }

        $activeIds = array_fill_keys(array_column($schema['properties'], 'id'), true);
        $archived = [];
        foreach ($schema['removed_properties'] ?? [] as $field) {
            if (!is_array($field) || !is_string($field['id'] ?? null) || $field['id'] === '') {
                throw new SheetsPreparationFailed('The saved root archive is incompatible. No rows were sent.', 'legacy_payload_unprojectable');
            }
            $id = $field['id'];
            $value = $answers[$id] ?? null;
            if (isset($activeIds[$id]) || $value === null || $value === '' || $value === []) {
                continue;
            }
            if (isset($archived[$id])) {
                throw new SheetsPreparationFailed('A saved root has ambiguous archived definitions. No rows were sent.', 'legacy_payload_unprojectable');
            }
            $archived[$id] = $field;
        }

        $liveForm = $this->integration->form;
        $columns = $this->data->columns;
        $frozen = clone $liveForm;
        $frozen->setAttribute('properties', $schema['properties']);
        $frozen->setAttribute('removed_properties', $schema['removed_properties'] ?? []);
        $frozen->setAttribute('language', $schema['language'] ?? 'he');
        $this->integration->setRelation('form', $frozen);
        try {
            $this->assertItemGroupExists();
            $this->data->columns = $this->formFields();
            // Locked root answers retain their saved definitions, not a child's
            // same-id definition. This form exists only for frozen formatting.
            $frozen->setAttribute('properties', array_merge($schema['properties'], array_values($archived)));
            foreach ($this->answerFields() as $column) {
                if (isset($archived[$column['id']])) {
                    $this->data->columns[] = [...$column, 'historical' => true];
                }
            }
            $attachmentCells = app(\App\Service\Integrations\Sheets\SheetsAttachmentProjection::class)->cells($delivery);
            foreach ($archived as $id => $field) {
                if (isset($delivery->payload['attachments']) && SubmissionFilePathService::carriesUploads($field)
                    && !array_key_exists($id, $attachmentCells)) {
                    throw new SheetsPreparationFailed(
                        'An archived upload has no verified frozen Drive projection. No fallback links were sent.',
                        'sheets_drive_projection_invalid'
                    );
                }
            }
            $formatAnswers = $answers;
            foreach ($attachmentCells as $fieldId => $cell) {
                $formatAnswers[$fieldId] = null;
            }
            $rows = $this->buildRows(
                $formatAnswers,
                $delivery->response_ref ?? SheetsSubmissionDelivery::referenceFor($delivery->form_submission_id)
            );
            foreach ($rows as &$row) {
                foreach ($this->data->columns as $index => $column) {
                    if (array_key_exists($column['id'] ?? '', $attachmentCells)) {
                        $row[$index] = $attachmentCells[$column['id']];
                    }
                }
            }
            unset($row);

            return [
                'columns' => $this->data->columns,
                'rows' => $rows,
            ];
        } finally {
            $this->integration->setRelation('form', $liveForm);
            $this->data->columns = $columns;
        }
    }

    public function currentColumns(): array
    {
        $this->assertItemGroupExists();

        return $this->formFields();
    }

    private function assertTechnicalColumnsPresent(array $headers, array $columns): void
    {
        if (!$this->data->writesItemRows()) {
            return;
        }
        foreach ($columns as $column) {
            if (!in_array($column['id'] ?? null, [self::RESPONSE_REF_COLUMN, self::ITEM_NUMBER_COLUMN], true)) {
                continue;
            }
            if (count(array_keys($headers, (string) $column['name'], true)) !== 1) {
                throw new SheetsPreparationFailed(
                    'A tracking column was deleted or its identity is ambiguous. Recheck the connection; no columns or response rows were recreated.',
                    'technical_columns_missing'
                );
            }
        }
    }

    /**
     * The child field id a column belongs to, or null if it is not one of this
     * group's columns.
     *
     * Scoped to the driving group on purpose: a form with two groups where only
     * one drives the rows must leave the other's columns blank rather than
     * filling them from an entry that has nothing to do with them.
     */
    private static function childIdFromColumn(string $columnId, string $groupId): ?string
    {
        $prefix = self::CHILD_COLUMN_PREFIX . $groupId . ':';

        return str_starts_with($columnId, $prefix)
            ? substr($columnId, strlen($prefix))
            : null;
    }

    /**
     * @param  array<string, mixed>  $group
     * @return array<string, array<string, mixed>>
     */
    private function childDefinitions(array $group): array
    {
        $fields = [];

        foreach (RepeaterSchema::childFields($group) as $child) {
            $id = (string) ($child['id'] ?? '');

            if ($id !== '') {
                $fields[$id] = $child;
            }
        }

        return $fields;
    }

    /**
     * One entry's value for one child column.
     *
     * Only a field the author declared to collect a quantity is allowed to
     * become an actual number, and only when the answer is an unambiguous plain
     * number. That narrowness is the point: totalling a column of amounts is
     * the reason this feature exists, and turning a reference code into
     * scientific notation is the reason everything else stays text.
     *
     * The rule is `NumericAnswer`, the same one the single-row sheet and the
     * xlsx export use, so one answer is one kind of cell wherever it lands. A
     * child question is an ordinary question — an amount inside a list is a
     * number for exactly the reasons an amount outside one is.
     */
    private function childCell(mixed $value, ?array $field): string|int|float
    {
        $type = $field['type'] ?? null;
        if ($type === 'computed') {
            // Analytical columns keep the numeric result (seconds for durations);
            // display templates belong to human-readable summaries.
            return NumericAnswer::value('number', $value) ?? SheetValue::asText($value);
        }

        return NumericAnswer::value($type, $value) ?? SheetValue::asText($value);
    }

    public function buildRow(array $submissionData): array
    {
        $formatter = (new FormSubmissionFormatter($this->integration->form, $submissionData))->useSignedUrlForFiles()->showHiddenFields()->outputStringsOnly();

        // A cell is text: a rich-text answer goes in as its words, not its
        // HTML. Still written RAW, so the text is never read as a formula.
        $fields = HtmlAnswers::asText($formatter->getFieldsWithValue());

        $submittedAt = $this->submittedAt($submissionData);

        return collect($this->data->columns)
            ->map(function (array $column) use ($fields, $submittedAt) {
                // Columns Formy does not own — another form's, or the owner's
                // own notes — are skipped without losing their position.
                if (($column['id'] ?? null) === null) {
                    return null;
                }

                if ($column['id'] === self::SUBMITTED_AT_COLUMN) {
                    return $submittedAt;
                }

                $field = Arr::first($fields, fn ($field) => $field['id'] === $column['id']);

                if (!$field) {
                    return '';
                }

                // Rows go up with `RAW`, which stores each value as the JSON
                // type it arrives as — so a string that reads like a number
                // becomes a *text* cell, which is what Google marks with a
                // leading `'` and what `SUM` and pivot tables ignore. Every
                // answer is a string by the time it gets here, because a number
                // field is a text input in the browser, so an amount would
                // otherwise never be a number in the sheet. Only field types
                // that collect a quantity are converted, and only when the
                // answer is an unambiguous plain number — see NumericAnswer.
                return NumericAnswer::value($field['type'] ?? null, $field['value']) ?? $field['value'];
            })
            ->toArray();
    }

    /**
     * When the answers were submitted, not when this row happened to be written.
     *
     * The two drift apart whenever the queue is backed up or a delivery is
     * retried, and a sheet that reports the retry time is worse than useless for
     * anyone reconciling it against their own records — so the submission's own
     * timestamp is read back. Falling forward to the current time keeps a
     * partially-formed submission from writing an empty cell.
     *
     * Written as text on purpose: rows go up with `RAW`, which is what stops an
     * answer beginning with `=` from being evaluated as a formula. That also
     * means the cell is a string rather than a date, so it is written
     * year-first — the one layout whose alphabetical order is also its
     * chronological order. `17/08/2026` would sort every August together
     * regardless of year, in a column people will absolutely sort and filter.
     */
    private function submittedAt(array $submissionData): string
    {
        $submissionId = $submissionData['submission_id'] ?? null;

        // Scoped to the form rather than looked up globally: the id is put here
        // by the job that stored the submission, but a lookup that can only
        // ever reach this form's own rows cannot be turned into a way of
        // reading someone else's.
        $submission = $submissionId
            ? $this->integration->form->submissions()->find($submissionId, ['created_at', 'completed_at'])
            : null;

        return Carbon::parse($submission?->completed_at ?? $submission?->created_at ?? now())
            ->setTimezone(self::DISPLAY_TIMEZONE)
            ->format('Y-m-d H:i');
    }

    public function submit(array $submissionData): static
    {
        try {
            return $this->write($submissionData);
        } catch (TableRowWriteFailed $e) {
            // Addressed by table id rather than by a range, so a renamed tab
            // cannot be what broke it. Re-running the write could only file the
            // answers twice.
            throw $e;
        } catch (\Exception $e) {
            // Ranges are addressed by tab title, so renaming a tab in Google
            // leaves this integration writing to a range that no longer parses
            // — and every submission from then on is lost. The gid survives a
            // rename, so the title is re-read from it and the write retried.
            if (!self::isInvalidRange($e) || !$this->refreshSheetName()) {
                throw $e;
            }

            return $this->write($submissionData);
        }
    }

    /**
     * Write one response's row, riding out Google blinking before the append.
     *
     * A one-row connection has no durable delivery behind it: the submission
     * listener runs it once, inline, and a failure is final. SheetsTransport
     * turns the SDK's own retries off for every Sheets call, because a retried
     * append whose acknowledgement was lost files the row twice. That left a
     * single 503 while reading the header row as the end of the response's row,
     * with the response safe in Formy and missing from the owner's sheet.
     *
     * Everything before the append can safely run again, which is what
     * SheetsPreparationFailed promises: nothing it covers sends an answer, and
     * each write it makes (the header row, extra columns, a table's border) is
     * decided against a fresh read of the sheet, so a repeat after a write whose
     * reply was lost finds the work done rather than doing it twice. The whole
     * attempt is repeated rather than the call that failed, because a resent
     * "add three columns" would add six.
     *
     * The append itself still gets exactly one attempt: its failures are never
     * a SheetsPreparationFailed.
     */
    protected function write(array $submissionData): static
    {
        $deadline = now()->addSeconds(self::PRE_APPEND_RETRY_BUDGET_SECONDS);

        for ($attempt = 1; ; $attempt++) {
            try {
                $this->writeOnce($submissionData);

                return $this;
            } catch (SheetsPreparationFailed $failure) {
                $delayMs = self::PRE_APPEND_RETRY_DELAYS_MS[$attempt - 1] ?? null;
                $cause = self::transientPreparationCause($failure);
                if ($delayMs === null || $cause === null || now()->addMilliseconds($delayMs)->gt($deadline)) {
                    throw $failure;
                }

                Log::warning('sheets.one_row.preparation_retrying', [
                    'form_integration_id' => $this->integration->id,
                    'attempt' => $attempt,
                    'cause' => $cause,
                    'retry_in_ms' => $delayMs,
                ]);
                Sleep::for($delayMs)->milliseconds();
            }
        }
    }

    private function writeOnce(array $submissionData): void
    {
        $this->prepareWrite();

        $row = $this->buildRow($submissionData);
        $this->assertConnectionStillActive();

        $this->addRow(
            $this->data->spreadsheet_id,
            $row
        );
    }

    /**
     * What made preparation fail, when it is worth asking again seconds later;
     * null when it is not.
     *
     * Only the generic wrapper qualifies. Every other reason code is a fact
     * about the connection (paused, replaced, its tab deleted, its columns
     * locked by another writer) that a retry would meet again. Under the
     * wrapper, Google saying it is overloaded or briefly unavailable (408, 429,
     * 5xx) or a request that never got an HTTP answer at all is transient; a
     * refusal, a database error or a redirect Sheets should never send is not.
     */
    private static function transientPreparationCause(SheetsPreparationFailed $failure): ?string
    {
        if ($failure->reasonCode !== 'sheets_preparation_failed') {
            return null;
        }

        $cause = $failure->getPrevious();
        if ($cause instanceof GoogleServiceException) {
            $status = (int) $cause->getCode();

            return $status === 408 || $status === 429 || ($status >= 500 && $status < 600)
                ? 'google_' . $status
                : null;
        }

        if ($cause instanceof ConnectException
            || ($cause instanceof RequestException && !$cause->hasResponse())) {
            return 'no_response';
        }

        return null;
    }

    /**
     * Write every row this response becomes, and report how many landed.
     *
     * Separate from `submit()` because the caller is a durable delivery that
     * has to record an outcome, and because a batch is only meaningful as a
     * whole: the count is what a recheck compares the sheet against when a
     * request times out with no answer.
     *
     * The retry has the same narrow licence as the single-row path — it runs
     * only once `refreshSheetName()` has proved the range never parsed, because
     * anything else could be replaying a write that already landed.
     */
    public function submitRows(array $submissionData, string $responseRef): int
    {
        return $this->retryRowWrite(fn () => $this->writeRows($submissionData, $responseRef));
    }

    public function submitFrozenRows(SheetsSubmissionDelivery $delivery): int
    {
        try {
            $frozen = $this->frozenRows($delivery);
        } catch (SheetsPreparationFailed $error) {
            throw $error;
        } catch (\Throwable $error) {
            throw new SheetsPreparationFailed(
                'This saved response cannot be projected from its schema snapshot. No rows were sent.',
                'legacy_payload_unprojectable',
                $error
            );
        }
        $known = array_fill_keys(array_column($frozen['columns'], 'id'), true);
        $known['submission_id'] = true;
        if ($this->data->repeater_field_id !== null) {
            $known[$this->data->repeater_field_id] = true;
        }
        foreach ($delivery->frozenAnswers() as $id => $value) {
            if (!isset($known[$id]) && $value !== null && $value !== '' && $value !== []) {
                throw new SheetsPreparationFailed(
                    'A saved answer has no compatible field in its schema snapshot. No rows were sent.',
                    'legacy_payload_unprojectable'
                );
            }
        }
        if ($delivery->expected_rows !== null && count($frozen['rows']) !== $delivery->expected_rows) {
            throw new SheetsPreparationFailed('The saved row count does not match its schema. No rows were sent.', 'payload_unreadable');
        }

        $previous = $this->historicalColumnIds;
        $this->historicalColumnIds = array_column($frozen['columns'], 'id');
        try {
            return $this->retryRowWrite(function () use ($frozen): int {
                // Reconcile today's headers, not the schema that accepted these answers.
                $this->prepareWrite();
                $rows = $this->projectFrozenRows($frozen);
                $this->assertConnectionStillActive();
                $this->addRows($this->data->spreadsheet_id, $rows);

                return count($rows);
            });
        } finally {
            $this->historicalColumnIds = $previous;
        }
    }

    private function projectFrozenRows(array $frozen): array
    {
        $indexes = [];
        $blank = [];
        foreach ($this->data->columns as $index => $column) {
            $id = $column['id'] ?? $column['retired_id'] ?? null;
            if ($id !== null) {
                $indexes[$id][] = $index;
            }
            $blank[] = ($column['id'] ?? null) === null ? null : '';
        }
        $rows = array_fill(0, count($frozen['rows']), $blank);
        $seen = [];
        foreach ($frozen['columns'] as $source => $field) {
            $id = $field['id'];
            $targets = $indexes[$id] ?? [];
            $values = array_column($frozen['rows'], $source);
            // A deliberately declined timestamp backfill is not a lost answer.
            if ($targets === [] && $id === self::SUBMITTED_AT_COLUMN && $this->data->timestamp_backfill_declined) {
                continue;
            }
            if ($targets === [] && !array_filter($values, fn ($value) => $value !== '' && $value !== null)) {
                continue;
            }
            if (count($targets) !== 1 || isset($seen[$id])) {
                throw new SheetsPreparationFailed(
                    'A saved answer has no unambiguous original column. Restore its column identity or export the saved response; no rows were sent.',
                    'legacy_payload_unprojectable'
                );
            }
            $seen[$id] = true;
            $target = $targets[0];
            $column = $this->data->columns[$target];
            if (($column['id'] ?? null) === null) {
                HeaderReconciler::assertHistoricalColumn($this->headerSnapshot, $column, $target);
            }
            foreach ($values as $row => $value) {
                $rows[$row][$target] = $value;
            }
        }

        return $rows;
    }

    private function retryRowWrite(callable $write): int
    {
        try {
            return $write();
        } catch (TableRowWriteFailed $e) {
            throw $e;
        } catch (\Exception $e) {
            if (!self::isInvalidRange($e) || !$this->refreshSheetName()) {
                throw $e;
            }

            return $write();
        }
    }

    protected function writeRows(array $submissionData, string $responseRef): int
    {
        $this->prepareWrite();

        $rows = $this->buildRows($submissionData, $responseRef);
        $this->assertConnectionStillActive();

        $this->addRows(
            $this->data->spreadsheet_id,
            $rows
        );

        return count($rows);
    }

    private static function isInvalidRange(\Exception $exception): bool
    {
        // A later rename does not prove that a timed-out append failed.
        return $exception instanceof GoogleServiceException
            && $exception->getCode() === 400
            && str_contains($exception->getMessage(), 'Unable to parse range');
    }

    private function assertItemGroupExists(): void
    {
        if ($this->data->row_mode === SpreadsheetTarget::ROW_MODE_ITEMS && $this->itemGroup() === null) {
            throw new SheetsPreparationFailed(
                'The item list selected for this connection no longer exists. Restore the list or create a new connection; no rows were sent.',
                'repeater_missing'
            );
        }
    }

    private function assertConnectionStillActive(): void
    {
        $current = FormIntegration::query()->find($this->integration->id);
        if (!$current || $current->integration_id !== $this->integration->integration_id) {
            throw new SheetsPreparationFailed('This connection was removed or replaced.', 'connection_removed');
        }
        if ($current->status !== FormIntegration::STATUS_ACTIVE) {
            throw new SheetsPreparationFailed('This connection is paused.', 'connection_paused');
        }
        if (SheetsProtocol::isV2($current) || SheetsProtocol::fenced($current)) {
            throw new SheetsPreparationFailed('The legacy writer was fenced by a layout conversion.', 'column_migration_pending');
        }
        $this->assertGoogleAccountUnchanged($current);
        if (!SpreadsheetData::isReady($current->data)) {
            throw new SheetsPreparationFailed('The spreadsheet setup is not complete.', 'destination_not_ready');
        }
    }

    private function assertGoogleAccountUnchanged(FormIntegration $current): void
    {
        // Refreshing model attributes must not make an already-created client
        // appear to belong to a different or disconnected account.
        $currentOauthId = $current->oauth_id === null ? null : (int) $current->oauth_id;
        if ($currentOauthId !== $this->oauthId) {
            throw new SheetsPreparationFailed('The Google connection changed during preparation.', 'google_disconnected');
        }
    }

    private function prepareWrite(): void
    {
        $this->headerSnapshot = [];
        $current = FormIntegration::query()->with('form')->find($this->integration->id);
        if (!$current || !$current->form) {
            throw new SheetsPreparationFailed('This connection or its form was deleted.', 'connection_removed');
        }
        if ($current->integration_id !== $this->integration->integration_id) {
            throw new SheetsPreparationFailed('This connection was replaced.', 'connection_changed');
        }
        if ($current->status !== FormIntegration::STATUS_ACTIVE) {
            throw new SheetsPreparationFailed('This connection is paused.', 'connection_paused');
        }
        $this->assertGoogleAccountUnchanged($current);
        SheetsProtocol::assertWriter($current);
        if (SheetsProtocol::isV2($current)) {
            throw new SheetsPreparationFailed('A legacy write cannot target a converted tab.', 'sheets_protocol_unavailable');
        }
        $this->integration = $current;
        $this->data = self::hydrate($current);
        $this->destinationSnapshot = null;
        if (!SpreadsheetData::isReady($current->data)) {
            throw new SheetsPreparationFailed('The spreadsheet setup is not complete.', 'destination_not_ready');
        }
        $this->assertItemGroupExists();

        try {
            $this->ensureHeadersCurrent();
            if ($this->destinationSnapshot === null) {
                $this->ensureSheetResolved(true);
                $headers = $this->readHeaderRow();
                if ($headers !== array_column($this->data->columns ?? [], 'name')) {
                    Cache::lock($this->headerLockKey(), self::HEADER_LOCK_SECONDS)
                        ->block(self::HEADER_LOCK_WAIT_SECONDS, function (): void {
                            $this->integration->refresh();
                            $this->data = self::hydrate($this->integration);
                            $this->syncHeaders();
                        });
                }
            }
            foreach (['sheet_id', 'sheet_name', 'spreadsheet_name'] as $field) {
                if (($this->integration->data->{$field} ?? null) !== $this->data->{$field}) {
                    $this->persist();
                    break;
                }
            }
        } catch (SheetsPreparationFailed $exception) {
            throw $exception;
        } catch (\Throwable $exception) {
            throw new SheetsPreparationFailed(
                'Could not prepare the spreadsheet headers. No submission rows were sent. ' . $exception->getMessage(),
                previous: $exception
            );
        }
    }

    /**
     * Re-read this integration's tab title from its gid.
     *
     * Reports whether the stored title had actually gone stale, and only then:
     * a retry is safe when the range never parsed, but replaying a submission
     * after a timeout or a quota error would write the row twice. Anything that
     * goes wrong while checking means the original failure is the honest one.
     */
    protected function refreshSheetName(): bool
    {
        if ($this->data->sheet_id === null || $this->data->spreadsheet_id === '') {
            return false;
        }

        try {
            [, $sheetName] = $this->resolveSheet(
                $this->get($this->data->spreadsheet_id),
                $this->data->sheet_id
            );
        } catch (\Exception) {
            return false;
        }

        if ($sheetName === $this->data->sheet_name) {
            return false;
        }

        $this->data->sheet_name = $sheetName;
        $this->persist();

        return true;
    }

    /**
     * Reconcile headers only when the form's fields or the destination have
     * actually moved.
     *
     * Under a lock, because a burst of submissions arriving after a field was
     * added would otherwise all read the pre-append header row and all append
     * the same column — leaving the sheet with duplicates and half the rows
     * misaligned. The lock is keyed on the destination rather than on this
     * integration, because the header row is what is being protected and two
     * forms can now share one.
     */
    private function ensureHeadersCurrent(): void
    {
        if ($this->data->columns_signature === $this->signature() && !$this->needsTimestampBackfill()) {
            return;
        }

        $lock = Cache::lock($this->headerLockKey(), self::HEADER_LOCK_SECONDS);

        try {
            $lock->block(self::HEADER_LOCK_WAIT_SECONDS, function (): void {
                // Another worker may have reconciled while we queued for the
                // lock, so the decision is re-taken against stored state.
                $this->integration->refresh();
                $this->data = self::hydrate($this->integration);

                $signatureCurrent = $this->data->columns_signature === $this->signature();

                if ($signatureCurrent && !$this->needsTimestampBackfill()) {
                    return;
                }

                // Nothing about the form moved, so the only reason to be here
                // is the timestamp backfill — which is allowed to append and
                // nothing else.
                $this->syncHeaders(additiveOnly: $signatureCurrent);
            });
        } catch (LockTimeoutException) {
            $this->integration->refresh();
            $this->data = self::hydrate($this->integration);

            if ($this->data->columns_signature === $this->signature() && !$this->needsTimestampBackfill()) {
                return;
            }

            throw new SheetsPreparationFailed(
                'The spreadsheet columns are being updated. No submission rows were sent.',
                'destination_not_ready'
            );
        }
    }

    /**
     * One spreadsheet, one lock. Unrelated spreadsheets never wait on each
     * other; forms that share a file always do.
     *
     * Keying on the tab would be tighter, but it is computed before the tab has
     * been resolved — so a row created before destinations existed (`sheet_id`
     * still null) and a new one pointed at that same first tab (`sheet_id` 0)
     * would rewrite one header row while holding two different locks. The file
     * is the coarser key and the correct one in every state.
     */
    private function headerLockKey(): string
    {
        return self::headerLockKeyFor($this->data->spreadsheet_id);
    }

    private static function headerLockKeyFor(string $spreadsheetId): string
    {
        return 'google-sheets-headers-' . md5($spreadsheetId);
    }

    /**
     * What the header row was last reconciled against. Changing a field's name
     * or id, or repointing the integration, invalidates it.
     *
     * Deliberately taken over the *answerable* fields rather than the full
     * column list, which also carries the timestamp. Folding the timestamp in
     * would have invalidated the fingerprint of every integration that already
     * existed, forcing all of them to reconcile on their next submission — and
     * a reconcile re-decides ownership of every column. Any header an owner had
     * retitled by hand in Google would have been released, blanked from then
     * on, and duplicated at the end of the row: a live spreadsheet broken by a
     * deploy rather than by anything its owner did. The column is instead added
     * by a separate backfill that reads the sheet first and only writes when it
     * can prove the result is purely additive.
     */
    private function signature(): string
    {
        $parts = [
            'spreadsheet' => $this->data->spreadsheet_id,
            'sheet' => $this->data->sheet_id,
            'fields' => $this->answerFields(),
        ];

        // Only item mode contributes the extra keys, so a connection that
        // writes one row per response produces byte-for-byte the fingerprint it
        // produced before this existed. Adding them unconditionally would
        // invalidate every stored signature at once and force every live
        // integration to reconcile on its next response - and a reconcile
        // re-decides ownership of every column. That is a deploy quietly
        // rewriting spreadsheets nobody touched, which is exactly the failure
        // the timestamp column was given its own backfill to avoid.
        if ($this->data->writesItemRows()) {
            $parts['row_mode'] = $this->data->row_mode;
            $parts['repeater'] = $this->data->repeater_field_id;
            // The expanded children are already in `fields`; this pins the
            // group's own name, which titles every one of them.
            $parts['group_name'] = (string) ($this->itemGroup()['name'] ?? '');
            if ($this->data->item_header_style === SpreadsheetTarget::ITEM_HEADER_FIELD) {
                $parts['item_header_style'] = $this->data->item_header_style;
            }
            if (!$this->data->show_technical_columns) {
                $parts['show_technical_columns'] = false;
            }
        }

        return md5(json_encode($parts));
    }

    protected function persist(): void
    {
        DB::transaction(function (): void {
            $current = FormIntegration::query()->whereKey($this->integration->id)->lockForUpdate()->first();
            $this->assertLegacyLayoutWritable();
            if (!$current || $current->integration_id !== $this->integration->integration_id) {
                throw new SheetsPreparationFailed('This connection was removed or replaced.', 'connection_removed');
            }

            $stored = (array) $current->data;
            $data = array_merge($stored, $this->data->toArray());
            foreach (['item_header_style', 'show_technical_columns', 'row_mode', 'repeater_field_id',
                'delivery_protocol', 'layout_generation', 'technical_columns_removed', 'column_ownership', 'column_migration_state',
                'attachment_link_mode', 'drive_integration_id', 'protocol_setup_state'] as $key) {
                if (array_key_exists($key, $stored)) {
                    $data[$key] = $stored[$key];
                }
            }
            $latest = self::hydrate($current);
            if (($data['setup_status'] ?? null) === 'ready'
                && ($latest->item_header_style !== $this->data->item_header_style
                    || $latest->show_technical_columns !== $this->data->show_technical_columns)) {
                $data['setup_status'] = 'pending';
            }
            $current->update(['data' => $data]);
            $this->integration->setRawAttributes($current->getAttributes(), true);
        });
    }

    public function addRow(string $id, array $values): static
    {
        return $this->addRows($id, [$values]);
    }

    /**
     * Append a whole batch in one request.
     *
     * One request rather than one per row, because a batch that fails halfway
     * leaves a response half-written: three budget lines become two, the totals
     * are wrong, and there is no safe way to finish the job — appending the
     * missing row means guessing which ones landed, and re-appending all three
     * duplicates the two that did. Google applies `values.append` and
     * `appendCells` atomically, so sending the batch as one is what makes the
     * outcome a single yes or no.
     *
     * @param  list<list<string|int|float|null>>  $rows
     */
    public function addRows(string $id, array $rows): static
    {
        if ($rows === []) {
            return $this;
        }
        $this->assertLegacyLayoutWritable();

        // Only a confirmed non-table uses range append. Failed inspection must
        // not silently place a response outside a customer's table.
        if ($this->writeIntoTable($id, $rows)) {
            return $this;
        }

        $valueRange = new ValueRange([
            // The SDK otherwise drops null entries (and can serialize sparse
            // rows as objects). Its placeholder preserves positional JSON nulls.
            'values' => array_map(
                fn (array $row) => array_map(fn ($cell) => $cell === null ? GoogleModel::NULL_VALUE : $cell, $row),
                $rows
            ),
        ]);

        $params = [
            // Numbers are sent as JSON numbers and land as numeric cells; text
            // is sent as text. `RAW` is what keeps an answer beginning with `=`
            // from being evaluated, and switching to `USER_ENTERED` to get
            // numeric cells would hand every respondent a formula injection.
            'valueInputOption' => 'RAW',
            // Without this Google may overwrite whatever sits below the table
            // it detects. Inserting rows keeps every neighbouring range intact,
            // which matters now that the sheet can be someone else's.
            'insertDataOption' => 'INSERT_ROWS',
        ];

        $response = $this->driver
            ->spreadsheets_values
            ->append(
                $id,
                $this->buildRange($rows[0]),
                $valueRange,
                $params
            );
        if ($response->getUpdates()?->getUpdatedRows() !== count($rows)) {
            throw new \RuntimeException('Google did not confirm the expected number of appended rows. Check the spreadsheet before retrying.');
        }

        return $this;
    }

    /**
     * A seam, so the write path can be exercised without a table in front of
     * it.
     *
     * @param list<list<string|int|float|null>> $rows
     */
    protected function writeIntoTable(string $id, array $rows): bool
    {
        $writer = new TableWriter($this->driver, $this->destinationSnapshot);
        $written = $writer->write(
            $id,
            $this->data->sheet_name,
            $this->data->sheet_id,
            $rows,
            function (?string $title): void {
                if ($title !== null && $title !== $this->data->sheet_name) {
                    $this->data->sheet_name = $title;
                    $this->persist();
                }
                // Table discovery/widening can block after the earlier guard.
                // Recheck before the first request that carries any answers.
                $this->assertConnectionStillActive();
            }
        );

        return $written;
    }

    protected function buildRange(array $values): string
    {
        $columnsCount = max(count($values), 1);
        $endColumn = $this->getColumnLetter($columnsCount);
        $range = "A1:{$endColumn}1";

        // Unqualified ranges resolve to the first tab. That was harmless while
        // Formy owned the file; it is a data-loss bug the moment a form is
        // pointed at a chosen tab in a spreadsheet with several.
        return $this->data->sheet_name !== ''
            ? self::quoteSheetTitle($this->data->sheet_name) . '!' . $range
            : $range;
    }

    /**
     * A1 notation quotes a sheet title in single quotes and escapes an inner
     * quote by doubling it. Titles are user-chosen — "Ali's answers" — so
     * skipping this turns a valid title into a malformed range.
     */
    public static function quoteSheetTitle(string $title): string
    {
        return "'" . str_replace("'", "''", $title) . "'";
    }

    protected function getColumnLetter(int $columnIndex): string
    {
        $columnLetter = '';
        while ($columnIndex > 0) {
            $columnIndex--;
            $columnLetter = chr(65 + ($columnIndex % 26)) . $columnLetter;
            $columnIndex = (int)($columnIndex / 26);
        }
        return $columnLetter;
    }
}
