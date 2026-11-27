<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use App\Models\Payments\PaymentConnection;
use App\Models\Workspace;

/**
 * Which forms take payments through which connection.
 *
 * The payment block stores the connection's public id in the form's
 * properties, so this reads properties rather than a join. The LIKE only
 * narrows the scan to forms that mention a connection at all; the decision is
 * made on the decoded block. Trashed forms are not counted: they take no
 * responses.
 */
class PaymentConnectionUsage
{
    /** @return array<string, int> connection public id => live forms using it */
    public function countsFor(Workspace $workspace): array
    {
        $counts = [];

        $this->formsMentioningConnections($workspace->id)
            ->each(function (Form $form) use (&$counts) {
                $connectionId = self::connectionIdOf($form->properties);
                if ($connectionId !== null) {
                    $counts[$connectionId] = ($counts[$connectionId] ?? 0) + 1;
                }
            });

        return $counts;
    }

    public function formsCount(PaymentConnection $connection): int
    {
        return $this->countsFor($connection->workspace)[$connection->public_id] ?? 0;
    }

    /** The connection a form's payment block points at, if it has one. */
    public static function connectionIdOf(mixed $properties): ?string
    {
        foreach (is_array($properties) ? $properties : [] as $property) {
            if (!is_array($property) || ($property['type'] ?? null) !== 'payment' || empty($property['provider'])) {
                continue;
            }

            $connectionId = $property['connection_id'] ?? null;

            return is_string($connectionId) && $connectionId !== '' ? $connectionId : null;
        }

        return null;
    }

    private function formsMentioningConnections(int $workspaceId)
    {
        return Form::query()
            ->where('workspace_id', $workspaceId)
            ->whereRaw('CAST(properties AS TEXT) LIKE ?', ['%connection_id%'])
            ->select(['id', 'properties'])
            ->lazyById(200);
    }
}
