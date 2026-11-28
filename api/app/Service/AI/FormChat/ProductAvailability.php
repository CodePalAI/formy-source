<?php

namespace App\Service\AI\FormChat;

use App\Models\Integration\FormIntegration;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Morning\MorningAvailability;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;

/**
 * Which deployment-gated parts of the product exist for one workspace.
 *
 * A plan feature says what an owner has bought; this says what the
 * installation actually runs. The two are different questions with different
 * honest answers: "it comes with Basic" is an upgrade, while "phone messages
 * are not switched on here" is not something money changes. The assistant is
 * told both, so it never describes a WhatsApp send that delivers nothing, nor
 * points an owner at an integration card the install does not render.
 *
 * Resolved from the same configuration each feature reads for itself, in the
 * job where the workspace is known, and carried to the prompt inside
 * `generation_params` the way plan features are. Absent facts are read as
 * "not available": every switch here fails closed.
 */
final class ProductAvailability
{
    /** Where the resolved facts ride inside `generation_params`. */
    public const PARAM_KEY = 'product_availability';

    /**
     * Every switch, matched by `DEPLOYMENT_SWITCHES` in `client/data/capabilities.js`.
     *
     * @var list<string>
     */
    public const SWITCHES = [
        'pdf', 'input_masks', 'sms', 'whatsapp', 'google_sheets', 'google_drive',
        'zapier', 'telegram', 'morning', 'custom_domains', 'mcp', 'computed_fields',
    ];

    /**
     * @return array<string, bool>
     */
    public static function forWorkspace(?Workspace $workspace): array
    {
        $google = filled(config('services.google.client_id')) && filled(config('services.google.client_secret'));
        $integrations = FormIntegration::getAllIntegrations();

        return [
            'pdf' => (bool) config('pdf.enabled', false),
            'input_masks' => (bool) config('formy.upstream_v2.input_masks', false),
            'sms' => self::phoneChannel(OutboundMessage::CHANNEL_SMS, $workspace),
            'whatsapp' => self::phoneChannel(OutboundMessage::CHANNEL_WHATSAPP, $workspace),
            'google_sheets' => $google,
            'google_drive' => $google && isset($integrations['google_drive']),
            'zapier' => (bool) config('services.zapier.enabled', false) && isset($integrations['zapier']),
            'telegram' => filled(config('services.telegram.bot_token')),
            'morning' => self::morning($workspace),
            'custom_domains' => (bool) config('custom-domains.enabled', false),
            'mcp' => (bool) config('mcp.formy.enabled', false),
            'computed_fields' => (bool) config('formy.computed_fields', false),
        ];
    }

    /**
     * The facts a turn carries, or none: an unknown switch is a closed one.
     *
     * @return array<string, bool>
     */
    public static function fromParams(array $params): array
    {
        $facts = $params[self::PARAM_KEY] ?? null;
        $resolved = array_fill_keys(self::SWITCHES, false);

        if (is_array($facts)) {
            foreach (self::SWITCHES as $switch) {
                $resolved[$switch] = ($facts[$switch] ?? false) === true;
            }
        }

        return $resolved;
    }

    /**
     * Whether a phone message on `$channel` can actually leave for this
     * workspace.
     *
     * The dispatcher answers for the installation. A managed provider is also
     * rolled out workspace by workspace, and a workspace outside that rollout
     * has every message refused at send time, so it is not live for them
     * either — however the editor's own flag reads.
     */
    private static function phoneChannel(string $channel, ?Workspace $workspace): bool
    {
        $dispatcher = MessageDispatcher::make();

        if (! $dispatcher->canDeliver($channel, $workspace?->id)) {
            return false;
        }

        if (! $dispatcher->usesManagedSigningReminder($channel)) {
            return true;
        }

        if ($channel === OutboundMessage::CHANNEL_SMS && config('messaging.channels.sms.all_workspaces', false) === true) {
            return true;
        }

        // An enterprise contract that switches the channel on reaches past the pilot list.
        if ($workspace !== null && app(EnterpriseContracts::class)->grantsChannel($workspace, $channel)) {
            return true;
        }

        $pilot = array_map('intval', (array) config('messaging.pilot_workspace_ids', []));

        return $workspace !== null && in_array((int) $workspace->id, $pilot, true);
    }

    /**
     * Morning at the deployment level for this workspace: the install switch
     * and its pilot list, or an account grant that reaches past both. The plan
     * is a separate gate, so "comes with Basic" and "not offered here" stay
     * distinguishable.
     */
    private static function morning(?Workspace $workspace): bool
    {
        if ($workspace === null) {
            return MorningAvailability::deploymentEnabled() && (array) config('morning.workspace_allowlist', []) === [];
        }

        return MorningAvailability::flagOverrides($workspace)
            || (MorningAvailability::deploymentEnabled() && MorningAvailability::workspaceAllowlisted($workspace));
    }
}
