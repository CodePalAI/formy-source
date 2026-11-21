<?php

namespace App\Integrations\External;

use App\Integrations\Handlers\AbstractIntegrationHandler;
use App\Integrations\Handlers\ActivepiecesIntegration;
use App\Integrations\Handlers\MakeIntegration;
use App\Integrations\Handlers\N8nIntegration;
use App\Integrations\Handlers\ZapierIntegration;

/**
 * An automation platform whose own app subscribes to a form from the outside,
 * rather than a person pasting a URL into the Formy UI.
 *
 * The two differ in exactly one respect that matters here - which key inside
 * `form_integrations.data` holds the subscribed URL - and that difference is
 * historical, not a design choice. Zapier's app has always written `hook_url`,
 * and `ZapierIntegration` reads it; the rest of the automation family reads
 * `webhook_url`, which is also what the Formy UI writes. Encoding it once here
 * is what lets an externally-created subscription and a hand-configured one be
 * the same row - visible, pausable and deletable from the same list.
 *
 * n8n and Activepieces are Formy's own connectors for those platforms
 * (`integrations/n8n`, `integrations/activepieces`). Their registry entries and
 * handlers predate the connectors, so a subscription lands on the row type
 * that already delivered to them.
 */
enum AutomationProvider: string
{
    case Zapier = 'zapier';
    case Make = 'make';
    case N8n = 'n8n';
    case Activepieces = 'activepieces';

    /**
     * The `form_integrations.integration_id` value rows carry, which is also
     * the key into the integrations registry resolving the card and handler.
     */
    public function integrationId(): string
    {
        return $this->value;
    }

    public function hookUrlKey(): string
    {
        return match ($this) {
            self::Zapier => 'hook_url',
            self::Make, self::N8n, self::Activepieces => 'webhook_url',
        };
    }

    /** @return class-string<AbstractIntegrationHandler> */
    public function handler(): string
    {
        return match ($this) {
            self::Zapier => ZapierIntegration::class,
            self::Make => MakeIntegration::class,
            self::N8n => N8nIntegration::class,
            self::Activepieces => ActivepiecesIntegration::class,
        };
    }
}
