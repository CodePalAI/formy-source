<?php

namespace App\Services\Messaging;

final class MetaTemplate
{
    /** @param list<array<string, mixed>> $components */
    public function __construct(
        public readonly string $name,
        public readonly string $languageCode,
        public readonly array $components,
        public readonly string $purpose,
    ) {
    }

    /** @return array<string, mixed> */
    public function toPayload(): array
    {
        return [
            'name' => $this->name,
            'language' => ['code' => $this->languageCode],
            'components' => $this->components,
        ];
    }
}
