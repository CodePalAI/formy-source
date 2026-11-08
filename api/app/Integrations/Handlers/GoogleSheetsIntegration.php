<?php

namespace App\Integrations\Handlers;

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SpreadsheetDirectory;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Service\Forms\RepeaterSchema;
use App\Service\Integrations\Sheets\SheetsAttachmentLinks;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;

class GoogleSheetsIntegration extends AbstractIntegrationHandler
{
    /**
     * Headers the last run stopped filling.
     *
     * @var list<string>
     */
    protected array $releasedColumns = [];

    public static function getValidationRules(?Form $form): array
    {
        // An untargeted copy is a new intent. Real destinations are fixed — the guard forces
        // the stored destination back on every update, and the UI shows it
        // read-only. Validating it again on update would only create a way to
        // fail: a spreadsheet drops out of the directory when the form that
        // created it is deleted, and that must not block the owner from
        // pausing this integration or editing its logic.
        $existing = $form && request()->route('integrationid') !== null
            ? $form->integrations()->find(request()->route('integrationid')) : null;
        if (request()->route('integrationid') !== null
            && (!$existing || !SheetsAttachmentLinks::canConfigureCopy($existing))) {
            return self::updateRules($form);
        }

        return [
            ...self::attachmentRules(),
            'mode' => ['nullable', Rule::in(SpreadsheetTarget::MODES)],

            // Only a spreadsheet Formy created for this workspace, under the
            // same Google account, can be joined — see SpreadsheetDirectory.
            // Validating it here means an unreachable destination is rejected
            // while the owner is still looking at the form, instead of becoming
            // an integration that saves cleanly and then fails on every
            // submission.
            'spreadsheet_id' => [
                'exclude_unless:data.mode,' . SpreadsheetTarget::MODE_EXISTING,
                'required',
                'string',
                Rule::in(self::allowedSpreadsheetIds($form)),
            ],

            // Null means "create a new tab for this form", which is the
            // recommended destination rather than a missing value.
            'sheet_id' => [
                'exclude_unless:data.mode,' . SpreadsheetTarget::MODE_EXISTING,
                'nullable',
                'integer',
                'min:0',

                // A tab receiving one row per item cannot also serve a form
                // writing one row per response: the second form's answers
                // would land under item columns, and every row in the file
                // would have to be read twice to tell which shape it is. Item
                // mode gets its own tab, which is what a null id asks for.
                'prohibited_if:data.row_mode,' . SpreadsheetTarget::ROW_MODE_ITEMS,
            ],

            // How many rows one response becomes. Absent means one per
            // response, which is what every connection made before this
            // existed does.
            'row_mode' => ['nullable', Rule::in(SpreadsheetTarget::ROW_MODES)],
            'item_header_style' => ['sometimes', 'required', Rule::in(SpreadsheetTarget::ITEM_HEADER_STYLES)],
            'show_technical_columns' => ['sometimes', 'required', 'boolean'],

            // Which repeatable group the rows are split by. Required in item
            // mode and validated against the form's own fields, so a
            // connection cannot be saved pointing at a group that is not
            // there — that would be an integration that looks configured and
            // then blocks on its first response.
            'repeater_field_id' => [
                'exclude_unless:data.row_mode,' . SpreadsheetTarget::ROW_MODE_ITEMS,
                'required',
                'string',
                Rule::in(self::repeaterFieldIds($form)),
            ],
        ];
    }

    /**
     * What an owner may still change once rows have been written.
     *
     * Not the row format, and not the group it splits by. Rows already in the
     * sheet were written under one shape and cannot be rewritten into another,
     * so switching would leave a sheet whose history means two different
     * things with nothing to say where the boundary is.
     *
     * The guard already forces the stored values back, so nothing can actually
     * change here. This exists so the attempt fails loudly: an owner who
     * believes they switched their sheet to one row per line and silently did
     * not would discover it from a spreadsheet that quietly kept its old shape.
     * Pausing an integration goes through its own endpoint and never reaches
     * these rules.
     *
     * @return array<string, mixed>
     */
    private static function updateRules(?Form $form): array
    {
        $stored = self::storedData($form);

        return [
            ...self::attachmentRules(),
            'item_header_style' => ['sometimes', 'required', Rule::in(SpreadsheetTarget::ITEM_HEADER_STYLES)],
            'show_technical_columns' => [
                'sometimes', 'required', 'boolean',
                ...(!empty($stored['technical_columns_removed']) ? [Rule::in([(bool) ($stored['show_technical_columns'] ?? true)])] : []),
            ],
            'row_mode' => [
                'nullable',
                Rule::in([SpreadsheetTarget::readRowMode($stored['row_mode'] ?? null)]),
            ],
            'repeater_field_id' => [
                'nullable',
                Rule::in([$stored['repeater_field_id'] ?? null]),
            ],
        ];
    }

    private static function attachmentRules(): array
    {
        return [
            'attachment_link_mode' => ['sometimes', 'required', Rule::in(SheetsAttachmentLinks::MODES)],
            'drive_integration_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private static function storedData(?Form $form): array
    {
        if (!$form) {
            return [];
        }

        $integration = $form->integrations()
            ->find((int) request()->route('integrationid'));

        return $integration ? (array) ($integration->data ?? []) : [];
    }

    /**
     * @return list<string>
     */
    private static function repeaterFieldIds(?Form $form): array
    {
        if (!$form) {
            return [];
        }

        return collect(RepeaterSchema::repeatersIn($form->properties ?? []))
            ->map(fn ($property) => (string) ($property['id'] ?? ''))
            ->filter()
            ->values()
            ->all();
    }

    /**
     * @return list<string>
     */
    private static function allowedSpreadsheetIds(?Form $form): array
    {
        if (!$form) {
            return [];
        }

        $oauthId = request()->input('oauth_id');

        return app(SpreadsheetDirectory::class)->allowedIdsFor(
            $form,
            is_numeric($oauthId) ? (int) $oauthId : null
        );
    }

    public static function isOAuthRequired(): bool
    {
        return true;
    }

    public static function getValidationAttributes(): array
    {
        return [
            'oauth_id' => trans('validation.attributes.google_account'),
            'data.spreadsheet_id' => trans('validation.attributes.spreadsheet'),
            'data.sheet_id' => trans('validation.attributes.spreadsheet_tab'),
            'data.row_mode' => trans('validation.attributes.spreadsheet_row_mode'),
            'data.repeater_field_id' => trans('validation.attributes.spreadsheet_repeater_field'),
            'data.attachment_link_mode' => trans('integrations.sheets_links.mode_label'),
            'data.drive_integration_id' => trans('integrations.sheets_links.source_label'),
        ];
    }

    public function handle(): void
    {
        $current = FormIntegration::query()
            ->whereKey($this->formIntegration->id)
            ->whereIn('integration_id', \App\Service\Integrations\Sheets\SheetsProtocol::INTEGRATION_IDS)
            ->with('form', 'provider')
            ->first();
        if (!$current || !$current->form || $current->status !== FormIntegration::STATUS_ACTIVE) {
            $this->skip('integration_inactive');

            return;
        }

        $this->formIntegration = $current;
        $this->integrationData = $current->data;
        $this->form = $current->form;
        $this->provider = $current->provider;

        if (\App\Service\Integrations\Sheets\SheetsProtocol::isV2($current) || SheetsAttachmentLinks::usesDrive($current->data)) {
            $owned = \App\Models\Integration\SheetsSubmissionDelivery::query()
                ->where('form_integration_id', $current->id)
                ->where('form_submission_id', $this->submissionData['submission_id'] ?? 0)->exists();
            $this->skip($owned ? 'sheets_delivery_owned' : 'sheets_legacy_delivery_deferred');

            return;
        }

        // An old generic notification job must not backfill a connection that
        // was created after first completion, not after a partial was started.
        $submission = isset($this->submissionData['submission_id'])
            ? $this->form->submissions()->find(
                $this->submissionData['submission_id'],
                ['status', 'created_at', 'completed_at']
            )
            : null;
        $completedAt = $submission?->completed_at
            ?? ($submission?->status === FormSubmission::STATUS_COMPLETED ? $submission->created_at : null);
        if ($completedAt && $current->created_at->gt($completedAt)) {
            $this->skip('integration_created_after_submission');

            return;
        }

        if (!$this->shouldRun()) {
            // Sheets also needs a connected account and a chosen spreadsheet,
            // so distinguish "filtered out" from "not finished setting up".
            $this->skip(
                $this->logicConditionsMet() ? 'integration_incomplete' : 'conditions_not_met'
            );

            return;
        }

        Log::debug('Creating Google Spreadsheet record', [
            'spreadsheet_id' => $this->getSpreadsheetId(),
            'form_id' => $this->form->id,
            'form_slug' => $this->form->slug,
        ]);

        $manager = $this->manager();

        $manager->submit($this->submissionData);

        $this->releasedColumns = $manager->releasedColumnNames();
    }

    protected function manager(): SpreadsheetManager
    {
        return (new Google($this->formIntegration))->sheets();
    }

    /**
     * The row went up, so the run succeeded — but if reconciliation let go of a
     * column, that column has quietly stopped being filled and the owner has no
     * other way to find out. The event carries the names so the history says
     * which ones, rather than leaving them to spot a blank column themselves.
     *
     * @return array<string, mixed>
     */
    protected function successEvent(): array
    {
        $event = parent::successEvent();

        if ($this->releasedColumns === [] || ($event['status'] ?? null) !== FormIntegrationsEvent::STATUS_SUCCESS) {
            return $event;
        }

        return [
            'status' => FormIntegrationsEvent::STATUS_SUCCESS,
            'data' => [
                'reason' => 'sheets_columns_released',
                'columns' => implode(', ', $this->releasedColumns),
            ],
        ];
    }

    protected function getSpreadsheetId(): string
    {
        // Deliberately not an exception. The spreadsheet is provisioned by a
        // queued job after the integration is saved, so "no spreadsheet yet"
        // is an ordinary state — and a permanent one if that job failed. Both
        // are reported through the skip path below as `integration_incomplete`,
        // which is a state the events modal explains, rather than as a raw PHP
        // message under a red error the owner cannot act on.
        return (string) ($this->integrationData->spreadsheet_id ?? '');
    }

    protected function shouldRun(): bool
    {
        return parent::shouldRun()
            && $this->formIntegration->oauth_id
            && $this->getSpreadsheetId() !== ''
            && $this->isProvisioned();
    }

    /**
     * Has the queued setup job actually reached this integration?
     *
     * A spreadsheet id is not the answer. When the owner joins an existing
     * spreadsheet they supply its id themselves, so it is stored the instant
     * they hit save — before the tab has been created and before the header
     * row has been reconciled. A submission arriving in that window used to
     * improvise a destination and append to another form's tab.
     *
     * `columns` is the marker because the server writes it and the client
     * cannot: it is stripped from every client payload, and it is present on
     * every row created before destinations existed, so those keep running.
     */
    protected function isProvisioned(): bool
    {
        return SpreadsheetData::isReady($this->integrationData);
    }
}
