<?php

namespace App\Integrations\Google\Drive;

use App\Models\Integration\FormIntegration;

/**
 * Keeps the client out of the folder id Formy recorded for itself.
 *
 * The integration endpoint stores whatever `data` it is handed, so every key
 * the UI round-trips is a key a request can rewrite. `root_folder_id` is not
 * one of them: it is written by the handler from Drive's own response, and a
 * request that could set it could repoint a live integration at any folder the
 * connected account can reach — including one belonging to somebody else who
 * shared it.
 *
 * The same reasoning as `SpreadsheetDestinationGuard`, for the same reason.
 * The *name* stays editable: renaming the root in Formy is a legitimate thing
 * to want, and the handler answers it by finding or creating that name and
 * recording the new id.
 */
class DriveDestinationGuard
{
    public const INTEGRATION_ID = 'google_drive';

    /**
     * Set by Formy from Drive's responses — never accepted from a request.
     */
    private const SERVER_OWNED = ['root_folder_id', 'root_folder_resolved_name'];

    /**
     * @param  array<string, mixed> $integrationData
     * @return array<string, mixed>
     */
    public function protectClientWrite(array $integrationData, ?FormIntegration $existing = null): array
    {
        if (($integrationData['integration_id'] ?? null) !== self::INTEGRATION_ID) {
            return $integrationData;
        }

        $data = (array) ($integrationData['data'] ?? []);
        $stored = (array) ($existing?->data ?? []);

        foreach (self::SERVER_OWNED as $key) {
            unset($data[$key]);

            // Carried across an ordinary settings save. Dropping it would send
            // the next submission back to finding the folder by name, which is
            // the failure this field exists to prevent.
            if (array_key_exists($key, $stored)) {
                $data[$key] = $stored[$key];
            }
        }

        $integrationData['data'] = $data;

        return $integrationData;
    }
}
