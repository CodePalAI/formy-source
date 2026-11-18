<?php

namespace App\Models\Integration;

use Illuminate\Database\Eloquent\Model;

class SheetsMetadataReservation extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'metadata_id' => 'integer',
            'sheet_id' => 'integer',
            'protocol_version' => 'integer',
            'layout_generation' => 'integer',
            'delivery_id' => 'integer',
            'form_integration_id' => 'integer',
            'projection' => 'array',
            'sent_at' => 'datetime',
            'confirmed_at' => 'datetime',
            'cleaned_at' => 'datetime',
        ];
    }

    public function metadata(?int $columnIndex = null): array
    {
        return [
            'metadataId' => $this->metadata_id,
            'metadataKey' => $this->metadata_key,
            'metadataValue' => $this->metadata_value,
            'visibility' => 'DOCUMENT',
            'location' => $columnIndex === null
                ? ['sheetId' => $this->sheet_id]
                : ['dimensionRange' => [
                    'sheetId' => $this->sheet_id,
                    'dimension' => 'COLUMNS',
                    'startIndex' => $columnIndex,
                    'endIndex' => $columnIndex + 1,
                ]],
        ];
    }

    public function matches(array $metadata): bool
    {
        return ($metadata['metadataId'] ?? null) === $this->metadata_id
            && ($metadata['metadataKey'] ?? null) === $this->metadata_key
            && ($metadata['metadataValue'] ?? null) === $this->metadata_value
            && ($metadata['visibility'] ?? null) === 'DOCUMENT'
            && ($this->kind === 'column'
                ? ($metadata['location']['dimensionRange']['sheetId'] ?? null) === $this->sheet_id
                : ($metadata['location']['sheetId'] ?? null) === $this->sheet_id);
    }
}
