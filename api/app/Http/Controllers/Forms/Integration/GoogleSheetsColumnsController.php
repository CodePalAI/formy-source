<?php

namespace App\Http\Controllers\Forms\Integration;

use App\Http\Controllers\Controller;
use App\Http\Resources\FormIntegrationResource;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Service\Forms\FormIntegrationGate;
use App\Service\Integrations\Sheets\SheetsColumnRemoval;
use App\Service\Integrations\Sheets\SheetsDeliveryResumer;
use App\Service\Integrations\Sheets\SheetsReceiptReconciler;
use Google\Service\Exception as GoogleServiceException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

class GoogleSheetsColumnsController extends Controller
{
    public function preflight(Form $form, string $integrationid, SheetsColumnRemoval $removal)
    {
        $integration = $this->integration($form, $integrationid);

        return $this->run(fn () => response()->json([
            'preflight' => $removal->summary($removal->preflight($integration)),
        ]), $integration);
    }

    public function remove(Request $request, Form $form, string $integrationid, SheetsColumnRemoval $removal)
    {
        $integration = $this->integration($form, $integrationid);
        FormIntegrationGate::assert($form, 'google_sheets');
        $validated = $request->validate([
            'confirmation' => ['required', 'string', 'size:64'],
            'spreadsheet_id' => ['required', 'string'],
            'sheet_id' => ['required', 'integer', 'min:0'],
            'acknowledge_formulas' => ['accepted'],
        ]);
        if ($validated['spreadsheet_id'] !== ($integration->data->spreadsheet_id ?? null)
            || $validated['sheet_id'] != ($integration->data->sheet_id ?? null)) {
            return response()->json(['code' => 'sheet_structure_changed'], 409);
        }

        return $this->run(function () use ($removal, $integration, $request, $validated) {
            $removal->remove($integration, $request->user()->id, $validated['confirmation']);

            return $this->updated($integration);
        }, $integration);
    }

    public function recover(Form $form, string $integrationid, SheetsColumnRemoval $removal)
    {
        $integration = $this->integration($form, $integrationid);

        return $this->run(function () use ($removal, $integration) {
            $removal->recover($integration);

            return $this->updated($integration);
        }, $integration);
    }

    public function cancel(Form $form, string $integrationid, SheetsColumnRemoval $removal)
    {
        $integration = $this->integration($form, $integrationid);

        return $this->run(function () use ($removal, $integration) {
            $removal->cancel($integration);
            app(SheetsDeliveryResumer::class)->resumeIntegration($integration->fresh());

            return $this->updated($integration);
        }, $integration);
    }

    public function recheck(Form $form, string $integrationid, SheetsReceiptReconciler $reconciler)
    {
        $integration = $this->integration($form, $integrationid);

        return $this->run(function () use ($reconciler, $integration) {
            $reconciler->recheckIntegration($integration);

            return $this->updated($integration);
        }, $integration);
    }

    private function integration(Form $form, string $id): FormIntegration
    {
        $this->authorize('manageIntegrations', $form);
        $integration = $form->integrations()->with('form', 'provider')->findOrFail((int) $id);
        abort_unless($integration->integration_id === 'google_sheets', 404);

        return $integration;
    }

    private function updated(FormIntegration $integration)
    {
        return response()->json([
            'form_integration' => FormIntegrationResource::make($integration->fresh(['provider.user', 'latestEvent'])),
        ]);
    }

    private function run(callable $operation, FormIntegration $integration)
    {
        try {
            return $operation();
        } catch (SheetsPreparationFailed $error) {
            $details = $error->reasonCode === 'shared_tab'
                ? ['sharing_connections' => $this->visibleSharingConnections($integration)] : [];

            return response()->json(['code' => $error->reasonCode, 'message' => $error->getMessage(), ...$details], 409);
        } catch (GoogleServiceException $error) {
            return response()->json(['code' => match ((int) $error->getCode()) {
                401 => 'google_disconnected',
                403 => 'google_permission_denied',
                404 => 'destination_missing',
                429 => 'google_rate_limited',
                default => 'migration_verification_unavailable',
            }], 503);
        }
    }

    private function visibleSharingConnections(FormIntegration $integration): array
    {
        return app(SheetsColumnRemoval::class)->sharingConnections($integration)->load('form.workspace')
            ->filter(fn (FormIntegration $other) => $other->form
                && (int) $other->form->workspace_id === (int) $integration->form->workspace_id
                && request()->user()->ownsForm($other->form)
                && Gate::allows('manageIntegrations', $other->form))
            ->map(fn (FormIntegration $other) => [
                'id' => (int) $other->id,
                'form_slug' => $other->form->slug,
                'form_title' => $other->form->title,
                'status' => $other->status,
            ])->values()->all();
    }
}
