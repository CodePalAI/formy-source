<?php

namespace App\Service\AI\FormChat;

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\Security\PublicWebhookUrl;

/**
 * A connection the owner asked for by pasting its address, turned into a
 * change they confirm.
 *
 * "Send every response to this Make scenario: https://hook.eu1.make.com/…" —
 * the owner already has the address; what they lack is the integrations tab,
 * the right card and the right field. The assistant prepares the connection
 * from the address they pasted, and never saves it itself: a connection sends
 * every future response, answers and all, somewhere outside Formy, so the
 * owner sees where and confirms. The confirmation saves it through the
 * integrations endpoint the card uses, with the card's own validation and
 * plan check.
 *
 * The address must be one the owner wrote, character for character
 * ({@see FormChatOwnerWords}). An address the model completed, corrected or
 * made up from a service's name is refused even when it looks right: a
 * webhook address is a credential, and a near miss delivers someone's
 * answers to a stranger.
 *
 * Only connections made from a pasted address are performed here. Google
 * Sheets, Drive, Telegram and Morning sign in to an account, which the owner
 * does themselves in the integrations tab.
 */
final class FormChatConnections
{
    public const ACTION = FormChatOperationSchemas::ACTION_CONNECT_INTEGRATION;

    /** Where the form's current connections ride inside the generation params. */
    public const PARAM_CONTEXT = 'connections';

    /** The plan feature Slack and Discord need (`api/config/plans.php`). */
    public const FEATURE = 'pro_integrations';

    /** Connections one answer may request: an owner pasting two addresses is common, ten is not. */
    public const MAX_PER_TURN = 3;

    /**
     * What the owner names => the integration its card creates. The
     * automation tools without a card of their own in this installation
     * connect through the generic webhook, which is what their own guides
     * describe ("Webhook" / "Catch Hook" trigger).
     */
    public const SERVICES = [
        'make' => 'make',
        'webhook' => 'webhook',
        'zapier' => 'webhook',
        'n8n' => 'webhook',
        'activepieces' => 'webhook',
        'albato' => 'webhook',
        'pabbly' => 'webhook',
        'slack' => 'slack',
        'discord' => 'discord',
    ];

    /** Where each integration stores its address. */
    public const URL_KEYS = [
        'make' => 'webhook_url',
        'webhook' => 'webhook_url',
        'slack' => 'slack_webhook_url',
        'discord' => 'discord_webhook_url',
    ];

    /** The address each chat service must start with (the handlers' `starts_with` rules). */
    private const PREFIXES = [
        'slack' => 'https://hooks.slack.com/',
        'discord' => 'https://discord.com/api/webhooks',
    ];

    /** What the Slack and Discord cards start with (`NotificationsMessageActions.vue`). */
    private const MESSAGE_DEFAULTS = [
        'message' => 'שליחה חדשה לטופס',
        'include_submission_data' => true,
        'include_hidden_fields_submission_data' => false,
        'link_open_form' => true,
        'link_edit_form' => true,
        'views_submissions_count' => true,
        'link_edit_submission' => true,
    ];

    public const FORM_NOT_SAVED = 'integration_form_not_saved';
    public const UNVOUCHED = 'integration_unvouched_url';
    public const INVALID_URL = 'integration_invalid_url';
    public const WRONG_SERVICE = 'integration_wrong_service';
    public const EXISTS = 'integration_exists';

    public const REASONS = [self::FORM_NOT_SAVED, self::UNVOUCHED, self::INVALID_URL, self::WRONG_SERVICE, self::EXISTS];

    /**
     * The form's connections that deliver to an address: which card, its
     * status, and the address — kept server-side to tell a repeat from a new
     * one; the prompt is shown the host alone.
     *
     * @return array{saved: bool, form_id?: int, existing?: list<array{integration_id: string, status: string, url: string}>}
     */
    public static function context(?Form $form): array
    {
        if ($form === null || $form->id === null) {
            return ['saved' => false];
        }

        $existing = [];
        foreach (FormIntegration::where('form_id', $form->id)->whereIn('integration_id', array_keys(self::URL_KEYS))->orderBy('id')->get() as $integration) {
            $data = (array) json_decode(json_encode($integration->data ?? []), true);
            $url = $data[self::URL_KEYS[$integration->integration_id]] ?? null;
            if (is_string($url) && $url !== '') {
                $existing[] = ['integration_id' => (string) $integration->integration_id, 'status' => (string) $integration->status, 'url' => $url];
            }
        }

        return ['saved' => true, 'form_id' => $form->id, 'existing' => $existing];
    }

    public static function promptListing(array $params): string
    {
        $context = self::contextFrom($params);
        if (! $context['saved']) {
            return 'The form has never been saved, so nothing can be connected to it until it is.';
        }
        if ($context['existing'] === []) {
            return 'Connections that send each response to an address: none.';
        }

        $lines = ['Connections that send each response to an address:'];
        foreach ($context['existing'] as $connection) {
            $lines[] = '- ' . $connection['integration_id'] . ' to ' . self::host($connection['url']) . ' (' . $connection['status'] . ')';
        }

        return implode("\n", $lines);
    }

    /**
     * Turn the answer's `connect_integration` entries into proposals the owner
     * confirms, or into the reason each cannot be one.
     *
     * @return array{proposals: list<array<string, mixed>>, outcomes: list<array<string, mixed>>}
     */
    public static function propose(mixed $formOperations, array $params): array
    {
        $result = ['proposals' => [], 'outcomes' => []];
        if (! is_array($formOperations)) {
            return $result;
        }

        $seen = [];
        $count = 0;
        foreach (array_values($formOperations) as $index => $operation) {
            if (! is_array($operation) || ($operation['action'] ?? null) !== self::ACTION) {
                continue;
            }
            if (++$count > self::MAX_PER_TURN) {
                $result['outcomes'][] = self::outcome($index, 'rejected', 'conflicting_operations');

                continue;
            }

            $built = self::build($operation, $params);
            if (isset($built['reason'])) {
                $result['outcomes'][] = self::outcome($index, $built['status'] ?? 'rejected', $built['reason'], $built['field'] ?? null, $built['value'] ?? null);

                continue;
            }

            // The same address twice in one answer is one connection.
            $key = self::comparable($built['proposal']['url']);
            if (isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;
            $result['proposals'][] = $built['proposal'];
        }

        return $result;
    }

    /** @return array{proposal: array<string, mixed>}|array{reason: string, status?: string, field?: ?string, value?: ?string} */
    private static function build(array $operation, array $params): array
    {
        $context = self::contextFrom($params);
        $service = is_string($operation['service'] ?? null) ? $operation['service'] : '';
        $integration = self::SERVICES[$service] ?? null;
        if ($integration === null) {
            return ['reason' => 'invalid_operation'];
        }
        if (! $context['saved']) {
            return ['reason' => self::FORM_NOT_SAVED, 'field' => $service];
        }
        if (isset(self::PREFIXES[$integration])
            && ! GeneratedFormCapabilities::fromParams($params)->allowsFeature(self::FEATURE)) {
            return ['reason' => 'capability_unavailable', 'field' => $service];
        }

        $url = is_string($operation['url'] ?? null) ? trim($operation['url']) : '';
        if ($url === '' || ! FormChatOwnerWords::fromParams($params)->wroteUrl($url)) {
            return ['reason' => self::UNVOUCHED, 'field' => $service];
        }
        $url = rtrim($url, '.,;');

        if (isset(self::PREFIXES[$integration])) {
            if (filter_var($url, FILTER_VALIDATE_URL) === false || ! str_starts_with($url, self::PREFIXES[$integration])) {
                return ['reason' => self::WRONG_SERVICE, 'field' => $service, 'value' => self::PREFIXES[$integration]];
            }
        } elseif (($error = PublicWebhookUrl::validate($url)) !== null) {
            return ['reason' => self::INVALID_URL, 'field' => $service, 'value' => mb_substr($error, 0, 200)];
        }

        foreach ($context['existing'] as $connection) {
            if (self::comparable($connection['url']) === self::comparable($url)) {
                return ['reason' => self::EXISTS, 'status' => 'no_change', 'field' => $service];
            }
        }

        $data = [self::URL_KEYS[$integration] => $url];
        if (isset(self::PREFIXES[$integration])) {
            $data += self::MESSAGE_DEFAULTS;
        }

        return ['proposal' => [
            'action' => self::ACTION,
            'form_id' => $context['form_id'],
            'service' => $service,
            'integration_id' => $integration,
            'url' => $url,
            'host' => self::host($url),
            // What the integrations endpoint saves, as the card would send it.
            'payload' => [
                'integration_id' => $integration,
                'status' => 'active',
                'data' => $data,
                'logic' => null,
            ],
        ]];
    }

    /** @return array{saved: bool, form_id: ?int, existing: list<array{integration_id: string, status: string, url: string}>} */
    private static function contextFrom(array $params): array
    {
        $context = is_array($params[self::PARAM_CONTEXT] ?? null) ? $params[self::PARAM_CONTEXT] : [];
        $saved = ($context['saved'] ?? false) === true && is_int($context['form_id'] ?? null);

        return [
            'saved' => $saved,
            'form_id' => $saved ? $context['form_id'] : null,
            'existing' => array_values(array_filter(
                is_array($context['existing'] ?? null) ? $context['existing'] : [],
                static fn (mixed $entry): bool => is_array($entry) && is_string($entry['url'] ?? null) && is_string($entry['integration_id'] ?? null),
            )),
        ];
    }

    /** An address as two spellings of it compare: scheme and host in lower case, no trailing slash. */
    private static function comparable(string $url): string
    {
        $parts = parse_url(trim($url));
        if (! is_array($parts) || ! isset($parts['host'])) {
            return rtrim(trim($url), '/');
        }

        return strtolower(($parts['scheme'] ?? '') . '://' . $parts['host'])
            . (isset($parts['port']) ? ':' . $parts['port'] : '')
            . rtrim($parts['path'] ?? '', '/')
            . (isset($parts['query']) ? '?' . $parts['query'] : '');
    }

    private static function host(string $url): string
    {
        $host = parse_url($url, PHP_URL_HOST);

        return is_string($host) ? strtolower($host) : '';
    }

    private static function outcome(int $index, string $status, ?string $reason, ?string $field = null, ?string $value = null): array
    {
        return array_filter([
            'operation_index' => $index,
            'action' => self::ACTION,
            'ref' => null,
            'status' => $status,
            'reason' => $reason,
            'id' => null,
            'name' => '',
            'changed_keys' => [],
            'field' => $field,
            'value' => $value,
        ], static fn (mixed $item, string $key): bool => ! in_array($key, ['field', 'value'], true) || $item !== null, ARRAY_FILTER_USE_BOTH);
    }
}
