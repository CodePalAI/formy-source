<?php

namespace App\Service\Integrations\Drive;

final readonly class DriveDeliveryOutcome
{
    public const READY = 'ready';
    public const PENDING = 'pending';
    public const UNAVAILABLE = 'unavailable';

    /**
     * @param array<string, list<array{source_key: string, id: string, link: string, folder_id: string, folder_link: string}>> $filesByField
     * @param array<string, list<int>> $sourceIndexesByField Original answer positions corresponding to filesByField.
     */
    public function __construct(
        public string $status,
        public ?string $reason = null,
        public array $filesByField = [],
        public array $sourceIndexesByField = [],
    ) {
    }
}
