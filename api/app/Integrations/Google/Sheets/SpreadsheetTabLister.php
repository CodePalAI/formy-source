<?php

namespace App\Integrations\Google\Sheets;

use App\Integrations\Google\GoogleOAuthClient;
use App\Models\OAuthProvider;
use Google\Service\Sheets;

/**
 * Reads the tab list of one spreadsheet, so the owner can choose where a form
 * writes without leaving Formy.
 *
 * Separate from SpreadsheetManager because that class is bound to a stored
 * integration and mutates it. Setting an integration up is the opposite: a
 * read, against a spreadsheet nothing points at yet.
 */
class SpreadsheetTabLister
{
    /**
     * @return array{title: string, url: string, sheets: list<array{id: int, name: string}>}
     */
    public function list(OAuthProvider $provider, string $spreadsheetId): array
    {
        $driver = $this->driverFor($provider);

        $spreadsheet = $driver->spreadsheets->get($spreadsheetId);

        return [
            'title' => (string) $spreadsheet->getProperties()->getTitle(),
            'url' => (string) $spreadsheet->spreadsheetUrl,
            'sheets' => array_values(array_map(
                fn ($sheet) => [
                    'id' => (int) $sheet->getProperties()->getSheetId(),
                    'name' => (string) $sheet->getProperties()->getTitle(),
                ],
                $spreadsheet->getSheets() ?? []
            )),
        ];
    }

    /**
     * The one seam in this class, so a test can drive the real Google client
     * over a recorded response instead of the network. Reading a payload Google
     * actually sends is the only way to know this parsing holds — every field
     * here is optional in the API, and Google omits `sheetId` entirely when it
     * is 0, which is the very first tab of every spreadsheet.
     */
    protected function driverFor(OAuthProvider $provider): Sheets
    {
        return new Sheets((new GoogleOAuthClient($provider))->getClient());
    }
}
