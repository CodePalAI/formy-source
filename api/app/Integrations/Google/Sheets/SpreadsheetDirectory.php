<?php

namespace App\Integrations\Google\Sheets;

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\GoogleSheetsDestination;
use App\Integrations\Data\SpreadsheetData;
use Illuminate\Support\Collection;

/**
 * The spreadsheets a form is allowed to be pointed at.
 *
 * Formy holds the `drive.file` Google scope, which grants access only to files
 * the app itself created or the account owner explicitly selected with Picker.
 * Selection is verified against Google and registered for this workspace only;
 * a browser-supplied id alone never authorizes a destination.
 * Deleting a connection stops its deliveries, not access to its Google file.
 * Its saved destination remains available for an explicitly chosen new connection.
 *
 * Two constraints are load-bearing rather than cosmetic:
 *
 * - **Same workspace.** A spreadsheet id is a capability; listing ids from
 *   workspaces the caller cannot see would leak them.
 * - **Same Google account.** Access was granted to the account that created the
 *   file. Offering a spreadsheet created by a colleague's account produces an
 *   integration that saves cleanly and then fails on every submission, which is
 *   the worst possible outcome — so those are never offered at all.
 */
class SpreadsheetDirectory
{
    public const INTEGRATION_ID = 'google_sheets';

    /**
     * @return Collection<int, array{spreadsheet_id: string, spreadsheet_name: string, url: string, form_titles: list<string>}>
     */
    public function availableFor(Form $form, ?int $oauthId): Collection
    {
        if (!$oauthId || !$form->workspace) {
            return collect();
        }

        $integrations = FormIntegration::query()
            ->withTrashed()
            ->whereIn('integration_id', \App\Service\Integrations\Sheets\SheetsProtocol::INTEGRATION_IDS)
            ->where('oauth_id', $oauthId)
            ->whereIn('form_id', $form->workspace->forms()->select('forms.id'))
            ->with('form:id,title')
            // Deterministic order, oldest first: an unordered query would
            // reshuffle the picker between renders, and creation order is also
            // what makes `form_titles` read chronologically — the first form
            // registered against the spreadsheet comes first.
            ->orderBy('id')
            ->get()
            ->filter(fn (FormIntegration $integration) => SpreadsheetData::isReady($integration->data))
            ->map(fn (FormIntegration $integration) => [
                'spreadsheet_id' => (string) ($integration->data?->spreadsheet_id ?? ''),
                'spreadsheet_name' => trim((string) ($integration->data?->spreadsheet_name ?? '')),
                'url' => (string) ($integration->data?->url ?? ''),
                'form_title' => (string) ($integration->form?->title ?? ''),
                'updated_at' => $integration->updated_at,
            ])
            ->filter(fn (array $candidate) => $candidate['spreadsheet_id'] !== '');

        $selected = GoogleSheetsDestination::query()
            ->where('workspace_id', $form->workspace_id)
            ->where('oauth_id', $oauthId)
            ->orderBy('id')
            ->get()
            ->map(fn (GoogleSheetsDestination $destination) => [
                'spreadsheet_id' => $destination->spreadsheet_id,
                'spreadsheet_name' => $destination->spreadsheet_name,
                'url' => 'https://docs.google.com/spreadsheets/d/' . $destination->spreadsheet_id . '/edit',
                'form_title' => '',
                'updated_at' => $destination->updated_at,
            ]);

        return $integrations->concat($selected)
            // One spreadsheet can already back several forms — that is the
            // point of the feature — so it is offered once with all its forms.
            ->groupBy('spreadsheet_id')
            ->map(fn (Collection $rows, string $spreadsheetId) => [
                'spreadsheet_id' => $spreadsheetId,
                // Use the most recently saved non-empty filename, never a
                // provider lookup per option. Legacy rows fall back in the UI.
                'spreadsheet_name' => $rows->sortByDesc('updated_at')
                    ->pluck('spreadsheet_name')->first(fn (string $name) => $name !== '') ?? '',
                'url' => (string) ($rows->pluck('url')->first(fn ($url) => $url !== '') ?? ''),
                'form_titles' => $rows
                    ->pluck('form_title')
                    ->filter(fn (string $title) => $title !== '')
                    ->unique()
                    ->values()
                    ->all(),
            ])
            ->values();
    }

    /**
     * @return list<string>
     */
    public function allowedIdsFor(Form $form, ?int $oauthId): array
    {
        return $this->availableFor($form, $oauthId)
            ->pluck('spreadsheet_id')
            ->all();
    }
}
