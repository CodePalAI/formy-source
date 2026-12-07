<?php

namespace App\Service\Morning\Partner;

use App\Models\Morning\MorningConnection;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningClient;
use App\Service\Morning\MorningPreviewService;

/**
 * Renders a made-up quotation through a connection, so the owner can see
 * which business it belongs to.
 *
 * Morning sends no business name with a connection, and verification only
 * reads fiscal defaults. A preview PDF is rendered by Morning with the
 * business's own header, which is the plainest evidence there is of whose
 * books a connection writes to. `documents/preview` creates, enriches and
 * sends nothing.
 */
class MorningSamplePreview
{
    public function __construct(
        private readonly MorningClient $client,
        private readonly MorningPreviewService $previews,
    ) {
    }

    /**
     * @return array<string, mixed> `{available, mime, file}` like the editor preview
     *
     * @throws MorningApiException
     */
    public function render(MorningConnection $connection): array
    {
        $response = $this->client->postSafe($connection, 'documents/preview', [
            'type' => 10,
            'lang' => 'he',
            'currency' => 'ILS',
            'vatType' => 0,
            'client' => ['name' => trans('messages.morning.partner.sample.client')],
            'income' => [[
                'description' => trans('messages.morning.partner.sample.description'),
                'quantity' => 1,
                'price' => 1,
                'currency' => 'ILS',
                'vatType' => 0,
            ]],
            'remarks' => trans('messages.morning.partner.sample.remarks'),
        ]);

        return $this->previews->sanitizeProviderPreview($response);
    }
}
