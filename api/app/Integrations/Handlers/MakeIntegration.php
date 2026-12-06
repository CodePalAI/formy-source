<?php

namespace App\Integrations\Handlers;

class MakeIntegration extends ExternalAutomationIntegration
{
    /**
     * Make refuses a webhook request over 5 MB, so a delivery carrying a large
     * PDF inline would never reach the scenario. Past this much base64 the
     * file is left out and the delivery keeps `pdf_url`, the signed link to
     * it, valid for 7 days; the margin leaves room for the answers around it.
     */
    private const MAX_INLINE_PDF_BYTES = 4 * 1024 * 1024;

    public static function shapeWebhookData(array $data): array
    {
        $data = parent::shapeWebhookData($data);

        if (is_string($data['pdf_base64'] ?? null) && strlen($data['pdf_base64']) > self::MAX_INLINE_PDF_BYTES) {
            unset($data['pdf_base64']);
        }

        return $data;
    }
}
