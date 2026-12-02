<?php

namespace App\Http\Controllers\Forms\Integration;

use App\Http\Controllers\Controller;
use App\Http\Requests\Integration\GoogleSheetsPickerRequest;
use App\Integrations\Google\Sheets\SpreadsheetDirectory;
use App\Integrations\Google\Sheets\SpreadsheetPicker;
use App\Integrations\Google\Sheets\SpreadsheetTabLister;
use App\Integrations\OAuth\OAuthProviderService;
use App\Models\Forms\Form;
use App\Models\OAuthProvider;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * Feeds the "where should this form write?" step of the Google Sheets setup.
 *
 * The fallback list is local; tabs and native Picker selections are checked
 * against Google only after the owner chooses a spreadsheet.
 */
class GoogleSheetsDestinationController extends Controller
{
    public function __construct(
        private readonly SpreadsheetDirectory $directory,
        private readonly SpreadsheetTabLister $tabLister,
        private readonly SpreadsheetPicker $picker,
    ) {
        $this->middleware('auth');
    }

    public function index(Request $request, Form $form)
    {
        $this->authorize('manageIntegrations', $form);

        $provider = $this->resolveProvider($request, $form);

        return $this->success([
            'spreadsheets' => $this->directory->availableFor($form, $provider->id),
            'picker' => $this->picker->statusFor($provider, $request->user()),
        ]);
    }

    public function pickerSession(GoogleSheetsPickerRequest $request, Form $form)
    {
        $provider = $this->resolvePickerProvider($request, $form);

        try {
            $session = $this->picker->session($provider);
        } catch (\Exception) {
            // Provider errors can contain credentials. Return only our message.
            throw ValidationException::withMessages([
                'oauth_id' => trans('validation.google_sheets.picker_reconnect'),
            ]);
        }

        return $this->success($session)
            ->header('Cache-Control', 'private, no-store')
            ->header('Pragma', 'no-cache');
    }

    public function pickerSelection(GoogleSheetsPickerRequest $request, Form $form)
    {
        $provider = $this->resolvePickerProvider($request, $form);

        try {
            $spreadsheet = $this->picker->select($form, $provider, $request->validated('spreadsheet_id'));
        } catch (\Exception) {
            throw ValidationException::withMessages([
                'spreadsheet_id' => trans('validation.google_sheets.picker_selection_unavailable'),
            ]);
        }

        return $this->success(['spreadsheet' => $spreadsheet]);
    }

    public function sheets(Request $request, Form $form, string $spreadsheetId)
    {
        $this->authorize('manageIntegrations', $form);

        $provider = $this->resolveProvider($request, $form);

        // Reject anything outside the workspace's own spreadsheets before
        // touching Google. Without this the endpoint would happily probe an
        // arbitrary id and report back whether this account can reach it.
        if (!in_array($spreadsheetId, $this->directory->allowedIdsFor($form, $provider->id), true)) {
            throw ValidationException::withMessages([
                'spreadsheet_id' => trans('validation.google_sheets.spreadsheet_unavailable'),
            ]);
        }

        try {
            return $this->success($this->tabLister->list($provider, $spreadsheetId));
        } catch (\Exception $e) {
            report($e);

            // Access can lapse between listing and choosing — the file gets
            // deleted, or the Google connection is revoked. Saying so beats a
            // 500, because the owner can act on it.
            throw ValidationException::withMessages([
                'spreadsheet_id' => trans('validation.google_sheets.spreadsheet_unreachable'),
            ]);
        }
    }

    private function resolvePickerProvider(Request $request, Form $form): OAuthProvider
    {
        $provider = $this->resolveProvider($request, $form);

        // Workspace sharing grants server-side use, never disclosure of a
        // colleague's bearer token or permission to browse their Drive.
        if ((int) $provider->user_id !== (int) $request->user()->id) {
            throw ValidationException::withMessages([
                'oauth_id' => trans('validation.google_sheets.picker_owner_only'),
            ]);
        }

        if (!$this->picker->hasScope($provider)) {
            throw ValidationException::withMessages([
                'oauth_id' => trans('validation.google_sheets.picker_reconnect'),
            ]);
        }

        if (!$this->picker->configured()) {
            throw ValidationException::withMessages([
                'picker' => trans('validation.google_sheets.picker_not_configured'),
            ]);
        }

        return $provider;
    }

    /**
     * The account has to be a Google account this workspace may act as — the
     * same rule the integration request applies — or the picker becomes a way
     * to enumerate other people's connected accounts.
     */
    private function resolveProvider(Request $request, Form $form): OAuthProvider
    {
        $validated = $request->validate([
            'oauth_id' => ['required', 'integer'],
        ]);

        $provider = OAuthProvider::query()
            ->whereKey($validated['oauth_id'])
            ->where('provider', OAuthProviderService::Google)
            ->when(
                $form->workspace,
                fn ($query) => $query->whereIn('user_id', $form->workspace->users()->select('users.id')),
                fn ($query) => $query->where('user_id', $request->user()?->id),
            )
            ->first();

        if (!$provider) {
            throw ValidationException::withMessages([
                'oauth_id' => trans('validation.integration_request.oauth_invalid'),
            ]);
        }

        return $provider;
    }
}
