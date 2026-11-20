<?php

namespace App\Service\Plans;

/** Discovery hints only. The roots service derives owners and rechecks mappings. */
final readonly class EntitlementReadSet
{
    public array $workspaceIds;
    public array $formWorkspaces;

    /** @param array<int, int> $formWorkspaces Server-resolved form ID => workspace ID. */
    public function __construct(
        public EntitlementProfile $profile,
        array $workspaceIds,
        array $formWorkspaces = [],
    ) {
        if (! array_is_list($workspaceIds) || count($workspaceIds) > 128
            || count($formWorkspaces) > 1024
            || ($workspaceIds === [] && ! $profile->includesAccountWorkspaces())) {
            throw new EntitlementException(EntitlementFailure::InvalidReadSet);
        }
        $seen = [];
        foreach ($workspaceIds as $id) {
            if (! self::identifier($id) || isset($seen[$id])) {
                throw new EntitlementException(EntitlementFailure::InvalidReadSet);
            }
            $seen[$id] = true;
        }
        foreach ($formWorkspaces as $formId => $workspaceId) {
            if (! self::identifier($formId) || ! self::identifier($workspaceId) || ! isset($seen[$workspaceId])) {
                throw new EntitlementException(EntitlementFailure::InvalidReadSet);
            }
        }
        sort($workspaceIds, SORT_NUMERIC);
        ksort($formWorkspaces, SORT_NUMERIC);
        $this->workspaceIds = $workspaceIds;
        $this->formWorkspaces = $formWorkspaces;
    }

    public static function identifier(mixed $value): bool
    {
        return is_int($value) && $value > 0 && $value <= 9007199254740991;
    }
}
