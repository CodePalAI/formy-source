<?php

namespace App\Http\Controllers\Forms\Integration;

use App\Http\Controllers\Controller;
use App\Events\Models\FormIntegrationCreated;
use App\Http\Requests\Integration\FormIntegrationsRequest;
use App\Http\Resources\FormIntegrationResource;
use App\Http\Resources\FormResource;
use App\Exceptions\FormRevisionException;
use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Google\Drive\DriveDestinationGuard;
use App\Integrations\Google\Sheets\SpreadsheetDestinationGuard;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Service\Forms\EmailFieldSubmissionCopyService;
use App\Service\Forms\FormIntegrationGate;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormRevision;
use App\Service\Integrations\Sheets\SheetsDeliveryResumer;
use App\Service\Integrations\Sheets\SheetsAttachmentLinks;
use App\Service\Integrations\Sms\SmsIntegrationSettings;
use App\Service\Morning\MorningActivationGuard;
use App\Service\Morning\MorningAvailability;
use App\Service\Plans\PlanPolicy;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class FormIntegrationsController extends Controller
{
    public function __construct(
        private readonly EmailFieldSubmissionCopyService $submissionCopyService,
        private readonly MorningActivationGuard $morningActivationGuard,
        private readonly SpreadsheetDestinationGuard $spreadsheetDestinationGuard,
        private readonly DriveDestinationGuard $driveDestinationGuard,
    ) {
        $this->middleware('auth');
    }

    public function index(Form $form)
    {
        $this->authorize('manageIntegrations', $form);

        $integrations = FormIntegration::query()
            ->where('form_id', $form->id)
            ->with(['provider.user', 'latestEvent'])
            ->get();

        return FormIntegrationResource::collection($integrations);
    }

    public function create(FormIntegrationsRequest $request, Form $form)
    {
        [$integration, $planWarning] = app(FormDefinitionOperations::class)->withLiveForm(
            $request->user(), $form,
            fn (Form $locked) => $this->createLocked($request, $locked),
            'manageIntegrations',
        );

        return $this->createdResponse($integration, $planWarning);
    }

    private function createLocked(FormIntegrationsRequest $request, Form $form): array
    {
        $this->authorize('manageIntegrations', $form);
        FormIntegrationGate::assert($form, (string) $request->integration_id);
        [$integrationData, $planWarning] = $this->prepareIntegrationData($request, $form);
        $this->ensureMorningActivationAllowed($form, (string) $request->integration_id, $integrationData);
        $integrationData = $this->submissionCopyService->protectClientWrite($form, $integrationData);
        $integrationData = $this->spreadsheetDestinationGuard->protectClientWrite($integrationData);
        $integrationData = app(SheetsAttachmentLinks::class)->protectSave($form, $integrationData);
        $integrationData = $this->driveDestinationGuard->protectClientWrite($integrationData);
        if ($request->integration_id === 'google_sheets' && SheetsAttachmentLinks::usesDrive($integrationData['data'] ?? [])
            && ($integrationData['data']['mode'] ?? null) === 'existing'
            && isset($integrationData['data']['sheet_id'])) {
            app(SheetsAttachmentLinks::class)->assertAdoptionCompatible(
                new FormIntegration(array_merge(['form_id' => $form->id], $integrationData))
            );
        }

        /** @var FormIntegration $formIntegration */
        $formIntegration = $request->integration_id === 'sms'
            ? app(SmsIntegrationSettings::class)->save($form, $integrationData, $request->user())
            : FormIntegration::create(array_merge(['form_id' => $form->id], $integrationData));

        return [$formIntegration, $planWarning];
    }

    private function createdResponse(FormIntegration $formIntegration, ?array $planWarning)
    {
        $formIntegration->refresh();
        // `latestEvent` too: without it the card reads a missing event as a
        // healthy one and shows a green tick on an integration that has never
        // run once.
        $formIntegration->load(['provider.user', 'latestEvent']);

        $payload = [
            'message' => trans('messages.integration.created'),
            'form_integration' => FormIntegrationResource::make($formIntegration)
        ];
        if ($planWarning !== null) {
            $payload['plan_limit_warning'] = $planWarning;
        }

        return $this->success($payload);
    }

    public function update(FormIntegrationsRequest $request, Form $form, string $integrationid)
    {
        $this->authorize('manageIntegrations', $form);
        FormIntegrationGate::assert($form, (string) $request->integration_id);
        $formIntegration = $form->integrations()->findOrFail((int) $integrationid);
        if ((string) $request->integration_id !== $formIntegration->integration_id
            && ($formIntegration->integration_id === 'google_sheets' || $request->integration_id === 'google_sheets')) {
            throw ValidationException::withMessages([
                'integration_id' => trans('validation.in', ['attribute' => 'integration']),
            ]);
        }
        $previousSheetsData = (array) $formIntegration->data;
        [$integrationData, $planWarning] = $this->prepareIntegrationData($request, $form, $formIntegration);
        $this->ensureMorningActivationAllowed(
            $form,
            (string) $request->integration_id,
            $integrationData,
            $formIntegration
        );
        $integrationData = $this->submissionCopyService->protectClientWrite(
            $form,
            $integrationData,
            $formIntegration
        );
        $integrationData = $this->spreadsheetDestinationGuard->protectClientWrite(
            $integrationData,
            $formIntegration
        );
        $integrationData = $this->driveDestinationGuard->protectClientWrite(
            $integrationData,
            $formIntegration
        );
        if ($request->integration_id === 'google_sheets'
            && SheetsAttachmentLinks::usesDrive($integrationData['data'] ?? [])
            && !\App\Service\Integrations\Sheets\SheetsProtocol::isV2($formIntegration)) {
            $links = app(SheetsAttachmentLinks::class);
            $links->protectSave($form, $integrationData, $formIntegration);
            $links->assertAdoptionCompatible($formIntegration);
        }
        if ($request->integration_id === 'google_sheets'
            && SheetsAttachmentLinks::canConfigureCopy($formIntegration)
            && ($integrationData['data']['mode'] ?? null) === 'existing'
            && isset($integrationData['data']['sheet_id'])) {
            app(SheetsAttachmentLinks::class)->assertAdoptionCompatible(
                new FormIntegration(array_merge(['form_id' => $form->id], $integrationData))
            );
        }
        if ($request->integration_id === 'sms') {
            $formIntegration = app(SmsIntegrationSettings::class)->save($form, $integrationData, $request->user(), $formIntegration);
        } elseif ($request->integration_id === 'google_sheets') {
            $formIntegration = DB::transaction(function () use ($formIntegration, $integrationData, $form) {
                $current = FormIntegration::query()->whereKey($formIntegration->id)->lockForUpdate()->firstOrFail();
                $protected = $this->spreadsheetDestinationGuard->protectClientWrite(
                    array_merge($integrationData, ['integration_id' => 'google_sheets']),
                    $current
                );
                if (\App\Service\Integrations\Sheets\SheetsProtocol::fenced($current)
                    && (($protected['data']['item_header_style'] ?? 'qualified') !== ($current->data->item_header_style ?? 'qualified')
                        || ($protected['data']['show_technical_columns'] ?? true) !== ($current->data->show_technical_columns ?? true))) {
                    throw ValidationException::withMessages(['data' => 'Column removal is in progress. Recheck or cancel it before changing the layout.']);
                }
                $protected = app(SheetsAttachmentLinks::class)->protectSave($form, $protected, $current);
                $current->update($protected);

                return $current;
            });
        } else {
            $formIntegration->update($integrationData);
        }
        if ($formIntegration->integration_id === 'google_sheets') {
            DB::transaction(function () use ($formIntegration, $previousSheetsData): void {
                $current = FormIntegration::query()->whereKey($formIntegration->id)->lockForUpdate()->firstOrFail();
                if (\App\Service\Integrations\Sheets\SheetsProtocol::fenced($current)) {
                    $formIntegration->setRawAttributes($current->getAttributes(), true);

                    return;
                }
                $currentData = (array) $current->data;
                $layoutChanged = ($previousSheetsData['item_header_style'] ?? 'qualified')
                        !== ($currentData['item_header_style'] ?? 'qualified')
                    || ($previousSheetsData['show_technical_columns'] ?? true)
                        !== ($currentData['show_technical_columns'] ?? true);
                if ($layoutChanged || !SpreadsheetData::isReady($currentData)) {
                    $current->update(['data' => array_merge($currentData, [
                        'setup_status' => 'pending', 'setup_error' => null,
                    ])]);
                    DB::afterCommit(fn () => FormIntegrationCreated::dispatch($current));
                }
                $formIntegration->setRawAttributes($current->getAttributes(), true);
            });
        }
        // `latestEvent` too: without it the card reads a missing event as a
        // healthy one and shows a green tick on an integration that has never
        // run once.
        $formIntegration->load(['provider.user', 'latestEvent']);

        $payload = [
            'message' => trans('messages.integration.updated'),
            'form_integration' => FormIntegrationResource::make($formIntegration)
        ];
        if ($planWarning !== null) {
            $payload['plan_limit_warning'] = $planWarning;
        }

        return $this->success($payload);
    }

    /**
     * Pause or resume without re-submitting the whole configuration.
     *
     * The full update endpoint is a replace: it revalidates every field, so a
     * row that has drifted out of validity — an OAuth token that expired, a
     * plan that lapsed — could not be switched off through it. Worse, only the
     * email and Morning settings forms ever rendered a status control at all,
     * so Slack, Discord, Telegram, Webhook and Sheets integrations had no
     * off switch anywhere in the product short of deleting them.
     */
    public function updateStatus(Request $request, Form $form, string $integrationid)
    {
        $this->authorize('manageIntegrations', $form);

        $validated = $request->validate([
            'status' => [
                'required',
                Rule::in([FormIntegration::STATUS_ACTIVE, FormIntegration::STATUS_INACTIVE]),
            ],
        ]);

        $formIntegration = $form->integrations()->findOrFail((int) $integrationid);
        $status = (string) $validated['status'];

        // Switching something off is always allowed — an entitlement that
        // lapsed must never trap a running integration. Switching it back on
        // is an activation and goes through the same gates as any other.
        if ($status === FormIntegration::STATUS_ACTIVE) {
            FormIntegrationGate::assert($form, (string) $formIntegration->integration_id);
            if ($formIntegration->integration_id === 'sms') {
                app(SmsIntegrationSettings::class)->assertCanActivate($formIntegration);
            }
            if ($formIntegration->integration_id === 'google_sheets'
                && SheetsAttachmentLinks::usesDrive($formIntegration->data)) {
                app(SheetsAttachmentLinks::class)->protectSave($form, [
                    'integration_id' => 'google_sheets', 'data' => (array) $formIntegration->data,
                ], $formIntegration);
            }
            $this->ensureMorningActivationAllowed(
                $form,
                (string) $formIntegration->integration_id,
                [
                    'status' => $status,
                    'data' => (array) ($formIntegration->data ?? []),
                ],
                $formIntegration
            );
        }

        $formIntegration->update(['status' => $status]);

        // Switching a spreadsheet connection back on has to bring its waiting
        // rows with it. Pausing parks responses rather than discarding them,
        // so an owner who resumes and finds the week they paused simply
        // missing from the sheet has been quietly given an incomplete book.
        if (
            $status === FormIntegration::STATUS_ACTIVE
            && $formIntegration->integration_id === 'google_sheets'
        ) {
            app(SheetsDeliveryResumer::class)->resumeIntegration($formIntegration);
        }

        $formIntegration->load(['provider.user', 'latestEvent']);

        return $this->success([
            'message' => trans(
                $status === FormIntegration::STATUS_ACTIVE
                    ? 'messages.integration.resumed'
                    : 'messages.integration.paused'
            ),
            'form_integration' => FormIntegrationResource::make($formIntegration),
        ]);
    }

    public function sheetsLinkOptions(Form $form)
    {
        $this->authorize('manageIntegrations', $form);

        return response()->json(app(SheetsAttachmentLinks::class)->options($form));
    }

    public function destroy(Request $request, Form $form, string $integrationid, FormDefinitionOperations $definitions)
    {
        $this->authorize('manageIntegrations', $form);
        $integration = $form->integrations()->findOrFail((int) $integrationid);
        $expected = $integration->integration_id === 'email' ? FormRevision::fromRequest($request, $form) : null;

        $remove = function (Form $lockedForm) use ($integrationid, $expected): void {
            $this->authorize('manageIntegrations', $lockedForm);
            $formIntegration = $lockedForm->integrations()
                ->lockForUpdate()
                ->findOrFail((int) $integrationid);
            $this->ensureMorningTeardownAllowed($lockedForm, $formIntegration);
            $isEmailIntegration = $formIntegration->integration_id === 'email';
            if ($isEmailIntegration && $expected === null) {
                throw new FormRevisionException('form_revision_required', 428);
            }
            $formIntegration->delete();

            if ($isEmailIntegration) {
                $this->submissionCopyService
                    ->cleanupPdfSettingsAfterEmailIntegrationDeletion($lockedForm);
            }
        };
        if ($expected !== null) {
            $definitions->locked($request->user(), $form, $expected, $remove, 'manageIntegrations');
        } else {
            DB::transaction(fn () => $remove(Form::whereKey($form->id)->lockForUpdate()->firstOrFail()));
        }

        if ($expected === null) {
            return $this->success(['message' => trans('messages.integration.deleted')]);
        }

        return $this->success([
            'message' => trans('messages.integration.deleted'),
            'form' => FormResource::make($form),
            'definition_revision' => $form->definition_revision,
            'etag' => $form->definitionEtag(),
        ])->header('ETag', $form->definitionEtag());
    }

    /**
     * A Morning row may be saved as a draft in any state, but it may only be
     * switched to active once the configuration is complete and a fresh
     * provider preview has proven Morning accepts it. Every other integration
     * can be flipped on freely — none of them create anything permanent.
     *
     * @param array<string, mixed> $integrationData
     */
    private function ensureMorningActivationAllowed(
        Form $form,
        string $integrationId,
        array $integrationData,
        ?FormIntegration $existing = null
    ): void {
        if ($integrationId === MorningAvailability::INTEGRATION_ID) {
            $this->morningActivationGuard->assertCanPersist($form, $integrationData);

            return;
        }

        // Overwriting an existing Morning row with a different integration is
        // not an activation, so the configuration and preview checks would be
        // meaningless here — but it does dismantle a live fiscal integration,
        // which is an admin act. Keyed off the stored row rather than the
        // submitted id, because the submitted id is exactly what an attacker
        // controls: posting `integration_id: webhook` at a Morning row's id
        // would otherwise skip every Morning guard and rewrite the row in
        // place, after which `IssueMorningDocuments` stops seeing it and
        // submissions silently stop producing invoices.
        $this->ensureMorningTeardownAllowed($form, $existing);
    }

    /**
     * Removing Morning from a form is as consequential as adding it: nothing
     * downstream announces that invoices stopped being issued.
     */
    private function ensureMorningTeardownAllowed(Form $form, ?FormIntegration $formIntegration): void
    {
        if ($formIntegration?->integration_id !== MorningAvailability::INTEGRATION_ID) {
            return;
        }

        $this->morningActivationGuard->assertAdministrable($form);
    }

    private function prepareIntegrationData(
        FormIntegrationsRequest $request,
        Form $form,
        ?FormIntegration $existing = null
    ): array {
        $integrationData = $request->toIntegrationData();
        if ((string) $request->integration_id !== 'email'
            || PlanPolicy::workspaceHasFeature($form->workspace, 'email_appearance')) {
            return [$integrationData, null];
        }

        $defaults = [
            'logo_url' => null,
            'font_family' => null,
            'font_color' => null,
            'outer_background_color' => '#f0f0f0',
            'inner_background_color' => '#ffffff',
        ];
        $data = (array) ($integrationData['data'] ?? []);
        // Retain saved appearance on downgrade without enabling it in sent mail.
        // Free content edits must neither erase the design nor rewrite paid fields.
        $saved = $existing?->integration_id === 'email' ? (array) $existing->data : [];
        $appearance = array_replace($defaults, array_intersect_key($saved, $defaults));
        $wasCustomized = false;
        foreach ($defaults as $key => $default) {
            if (!array_key_exists($key, $data)) {
                continue;
            }
            $incoming = $data[$key] ?: $default;
            $stored = $appearance[$key] ?: $default;
            $wasCustomized = str_ends_with($key, '_color') && is_string($incoming) && is_string($stored)
                ? strtolower(trim($incoming)) !== strtolower(trim($stored))
                : $incoming !== $stored;
            if ($wasCustomized) {
                break;
            }
        }

        $integrationData['data'] = array_merge($data, $appearance);
        $warning = $wasCustomized
            ? PlanPolicy::buildLimitWarning('email_appearance', 'email_appearance')
            : null;

        return [$integrationData, $warning];
    }
}
