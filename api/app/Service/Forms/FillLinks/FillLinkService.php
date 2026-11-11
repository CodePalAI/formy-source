<?php

namespace App\Service\Forms\FillLinks;

use App\Models\Forms\FillLink;
use App\Models\Forms\Form;
use App\Service\Forms\PrefillLinkValue;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Creating and opening personal fill links.
 *
 * Values arrive raw (whatever the CRM card holds) and are shaped here with
 * {@see PrefillLinkValue}, exactly as the share tab's prefilled links are, so
 * the form opens with answers it can hold and the server will accept. A
 * value that cannot be shaped is not guessed: that field is simply asked.
 *
 * A field gets a mode for this one person:
 *  - `ask`: empty, the person answers it;
 *  - `confirm`: shown filled, the person may correct it;
 *  - `lock`: shown filled and read-only; the server keeps the sender's value;
 *  - `hide`: not shown at all because it is known; the server fills it in.
 */
final class FillLinkService
{
    public const TOKEN_LENGTH = 32;

    public static function make(): self
    {
        return new self();
    }

    /**
     * @param array{
     *   channel: string,
     *   is_test?: bool,
     *   recipient?: array{name?: ?string, phone?: ?string, email?: ?string},
     *   values?: array<string, mixed>,
     *   policies?: array<string, string>,
     *   external_ref?: ?array,
     *   sender?: array{user_id?: ?int, fireberry_identity_id?: ?int, name?: ?string, source?: string},
     *   entitled?: bool,
     *   ttl_days?: int,
     * } $attributes
     * @return array{link: FillLink, token: string, url: string, refused: array<string,string>}
     */
    public function create(Form $form, array $attributes): array
    {
        [$prefill, $modes, $refused] = $this->shape($form, (array) ($attributes['values'] ?? []), (array) ($attributes['policies'] ?? []));

        $token = Str::random(self::TOKEN_LENGTH);
        $recipient = (array) ($attributes['recipient'] ?? []);
        $sender = (array) ($attributes['sender'] ?? []);
        $externalRef = is_array($attributes['external_ref'] ?? null) ? $attributes['external_ref'] : null;

        $link = FillLink::query()->create([
            'form_id' => $form->id,
            'workspace_id' => $form->workspace_id,
            'token_hash' => FillLink::hashToken($token),
            'status' => FillLink::STATUS_CREATED,
            'channel' => in_array($attributes['channel'] ?? null, FillLink::CHANNELS, true) ? $attributes['channel'] : FillLink::CHANNEL_COPY,
            'is_test' => (bool) ($attributes['is_test'] ?? false),
            'recipient_name' => self::clip($recipient['name'] ?? null, 120),
            'recipient_phone' => self::clip($recipient['phone'] ?? null, 32),
            'recipient_email' => self::clip($recipient['email'] ?? null, 255),
            'prefill' => $prefill,
            'field_modes' => $modes,
            'external_ref' => $externalRef,
            'external_partner' => $externalRef['partner'] ?? null,
            'external_record_id' => isset($externalRef['record_id']) ? strtolower((string) $externalRef['record_id']) : null,
            'partner_connection_id' => isset($externalRef['connection_id']) ? (int) $externalRef['connection_id'] : null,
            'sent_by_user_id' => $sender['user_id'] ?? null,
            'sent_by_fireberry_identity_id' => $sender['fireberry_identity_id'] ?? null,
            'sent_by_name' => self::clip($sender['name'] ?? null, 120),
            'source' => $sender['source'] ?? FillLink::SOURCE_API,
            'expires_at' => now()->addDays(max(1, (int) ($attributes['ttl_days'] ?? config('fireberry.fill_links.ttl_days', 30)))),
            // True only when the sender reserved this document at send time
            // (FireberrySendService); see FillLinkSubmissions::quotaExempt().
            'entitled_at_send' => (bool) ($attributes['entitled'] ?? false),
        ]);

        return ['link' => $link, 'token' => $token, 'url' => self::url($token), 'refused' => $refused];
    }

    /** The link a recipient opens. Carries nothing but the token. */
    public static function url(string $token): string
    {
        return rtrim((string) (config('app.front_url') ?: config('app.url')), '/') . '/r/' . $token;
    }

    public function findByToken(?string $token): ?FillLink
    {
        if (! is_string($token) || strlen($token) !== self::TOKEN_LENGTH || preg_match('/[^A-Za-z0-9]/', $token) === 1) {
            return null;
        }

        return FillLink::query()->where('token_hash', FillLink::hashToken($token))->first();
    }

    /**
     * The recipient opens their link: the first open is recorded, once.
     *
     * @return array<string,mixed>|null null when there is no such link
     */
    public function open(string $token): ?array
    {
        $link = $this->findByToken($token);

        if ($link === null || $link->form === null) {
            return null;
        }

        if ($link->isOpenable() && $link->first_opened_at === null) {
            DB::transaction(function () use ($link) {
                $locked = FillLink::query()->lockForUpdate()->find($link->id);
                if ($locked !== null && $locked->first_opened_at === null) {
                    $locked->forceFill([
                        'first_opened_at' => now(),
                        'status' => in_array($locked->status, [FillLink::STATUS_CREATED, FillLink::STATUS_SENT], true)
                            ? FillLink::STATUS_OPENED : $locked->status,
                    ])->save();
                    $link->setRawAttributes($locked->getAttributes(), true);
                }
            });
            event(new FillLinkOpened($link->id));
        }

        $status = $link->effectiveStatus();
        $payload = [
            'status' => $status,
            'form_slug' => $link->form->slug,
            'sender_name' => $link->sent_by_name,
            'recipient_name' => $link->recipient_name,
            'expires_at' => $link->expires_at?->toIso8601String(),
        ];

        if (! $link->isOpenable()) {
            return $payload;
        }

        $prefill = is_array($link->prefill) ? $link->prefill : [];
        $params = [];
        foreach ($prefill as $fieldId => $shaped) {
            foreach ((array) ($shaped['params'] ?? []) as $pair) {
                if (is_array($pair) && count($pair) === 2) {
                    $params[] = [(string) $pair[0], (string) $pair[1]];
                }
            }
        }

        return array_merge($payload, [
            'params' => $params,
            'modes' => (object) $link->modes(),
            'known_count' => count(array_filter($link->modes(), fn ($mode) => $mode === FillLink::MODE_HIDE)),
        ]);
    }

    /**
     * Shape raw values against the form's fields and decide each field's mode.
     *
     * @return array{0: array<string, array{params: list<array{0:string,1:string}>, display: string}>, 1: array<string,string>, 2: array<string,string>}
     */
    public function shape(Form $form, array $values, array $policies): array
    {
        $fields = collect((array) $form->properties)->filter(fn ($field) => is_array($field) && isset($field['id']))
            ->keyBy(fn ($field) => (string) $field['id']);
        $today = CarbonImmutable::now(PrefillLinkValue::TIMEZONE);
        $prefill = [];
        $modes = [];
        $refused = [];

        foreach ($values as $fieldId => $raw) {
            $field = $fields->get((string) $fieldId);

            if ($field === null || $raw === null || $raw === '' || $raw === []) {
                continue;
            }

            $result = PrefillLinkValue::resolve($field, is_array($raw) ? array_values($raw) : [$raw], $today);

            if (! ($result['ok'] ?? false)) {
                $refused[(string) $fieldId] = (string) ($result['reason'] ?? PrefillLinkValue::INVALID_VALUE);
                continue;
            }

            $prefill[(string) $fieldId] = ['params' => $result['params'], 'display' => (string) ($result['display'] ?? '')];
            $policy = $policies[$fieldId] ?? FillLink::MODE_CONFIRM;
            $modes[(string) $fieldId] = in_array($policy, [FillLink::MODE_CONFIRM, FillLink::MODE_LOCK, FillLink::MODE_HIDE], true)
                ? $policy
                : FillLink::MODE_CONFIRM;
        }

        return [$prefill, $modes, $refused];
    }

    private static function clip(?string $value, int $length): ?string
    {
        $value = trim((string) $value);

        return $value === '' ? null : mb_substr($value, 0, $length);
    }
}
