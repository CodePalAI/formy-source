<?php

namespace App\Integrations\Google\Sheets;

use App\Integrations\Google\GoogleOAuthClient;
use App\Models\Forms\Form;
use App\Models\Integration\GoogleSheetsDestination;
use App\Models\OAuthProvider;
use App\Models\User;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Http;

class SpreadsheetPicker
{
    public const SCOPE = 'https://www.googleapis.com/auth/drive.file';

    public function configured(): bool
    {
        return trim((string) config('services.google.picker_api_key')) !== ''
            && preg_match('/^[1-9][0-9]*$/D', trim((string) config('services.google.picker_app_id'))) === 1;
    }

    /** @return array{available: bool, reason: ?string} */
    public function statusFor(OAuthProvider $provider, User $user): array
    {
        $reason = match (true) {
            !$this->configured() => 'not_configured',
            (int) $provider->user_id !== (int) $user->id => 'account_owner',
            !$this->hasScope($provider) => 'missing_scope',
            default => null,
        };

        return ['available' => $reason === null, 'reason' => $reason];
    }

    public function hasScope(OAuthProvider $provider): bool
    {
        return in_array(self::SCOPE, $provider->scopes ?? [], true);
    }

    /**
     * Never serialize the SDK token array: it can also contain a refresh token.
     *
     * @return array{access_token: string, api_key: string, app_id: string}
     */
    public function session(OAuthProvider $provider): array
    {
        return [
            'access_token' => $this->accessToken($provider),
            'api_key' => trim((string) config('services.google.picker_api_key')),
            'app_id' => trim((string) config('services.google.picker_app_id')),
        ];
    }

    /**
     * Picker grants drive.file access at Google; the browser's callback alone
     * is not evidence of that grant, the file's type, or write permission.
     *
     * @return array{spreadsheet_id: string, spreadsheet_name: string, url: string, form_titles: array}
     */
    public function select(Form $form, OAuthProvider $provider, string $spreadsheetId): array
    {
        $file = Http::withToken($this->accessToken($provider))
            ->connectTimeout(5)
            ->timeout(10)
            ->retry(3, 200, function (\Exception $exception) {
                return !$exception instanceof RequestException
                    || $exception->response->status() === 429
                    || $exception->response->serverError();
            }, throw: false)
            ->get('https://www.googleapis.com/drive/v3/files/' . rawurlencode($spreadsheetId), [
                'fields' => 'id,name,mimeType,trashed,capabilities(canEdit)',
                'supportsAllDrives' => 'true',
            ])
            ->throw()
            ->json();

        if (!is_array($file)
            || ($file['id'] ?? null) !== $spreadsheetId
            || ($file['mimeType'] ?? null) !== 'application/vnd.google-apps.spreadsheet'
            || ($file['trashed'] ?? null) !== false
            || data_get($file, 'capabilities.canEdit') !== true
            || !is_string($file['name'] ?? null)
            || trim($file['name']) === '') {
            throw new \UnexpectedValueException('Google did not confirm an editable spreadsheet.');
        }

        GoogleSheetsDestination::updateOrCreate([
            'workspace_id' => $form->workspace_id,
            'oauth_id' => $provider->id,
            'spreadsheet_id' => $spreadsheetId,
        ], [
            'spreadsheet_name' => $file['name'],
        ]);

        return [
            'spreadsheet_id' => $spreadsheetId,
            'spreadsheet_name' => $file['name'],
            'url' => 'https://docs.google.com/spreadsheets/d/' . $spreadsheetId . '/edit',
            'form_titles' => [],
        ];
    }

    private function accessToken(OAuthProvider $provider): string
    {
        return app(GoogleOAuthClient::class, ['provider' => $provider])->getAccessTokenString();
    }
}
