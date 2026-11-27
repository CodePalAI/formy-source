<?php

namespace App\Service\AI\DocumentText;

readonly class ExtractedDocumentText
{
    public function __construct(
        public string $text,
        public string $kind,
        public string $description,
    ) {
    }
}
