<?php

namespace App\Service\Fireberry\Send;

use App\Mail\Fireberry\FillLinkInvitationMail;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryTemplate;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Service\Fireberry\Billing\FireberryEntitlement;
use App\Service\Fireberry\Billing\PartnerTrialService;
use App\Service\Fireberry\FireberryAvailability;
use App\Service\Forms\FillLinks\FillLinkService;
use App\Service\Partners\Connections\PartnerConnections;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * Sending a form from a Fireberry card.
 *
 * The component sends the card's current values for the template's mapped
 * fields (read through Fireberry's SDK as the signed-in user); nothing else
 * from the CRM reaches Formy. Each mapped field's policy decides whether a
 * known value is hidden, shown to confirm or locked; an empty one is asked.
 *
 * A test (the QR to try on your own phone, or a form to yourself) is free
 * before the trial and capped; any other send is real, and the first real
 * send starts the Fireberry trial. A real send also reserves its signed
 * document, so a link that goes out always completes.
 */
final class FireberrySendService
{
    public const CHANNELS = [
        FillLink::CHANNEL_SMS, FillLink::CHANNEL_EMAIL, FillLink::CHANNEL_WHATSAPP_ME,
        FillLink::CHANNEL_COPY, FillLink::CHANNEL_QR, FillLink::CHANNEL_SELF,
    ];

    public function __construct(
        private readonly FireberryEntitlement $entitlement,
        private readonly PartnerTrialService $trials,
        private readonly FillLinkService $links,
    ) {
    }

    /**
     * @return array<string, mixed>
     *
     * @throws FireberrySendException
     */
    public function send(FireberryIdentity $identity, PartnerConnection $connection, array $input): array
    {
        $template = FireberryTemplate::query()->with('form')
            ->usableBy($connection)
            ->find((int) ($input['template_id'] ?? 0));
        $form = $template?->form;

        if ($template === null || ! $template->enabled || $form === null || $form->visibility !== 'public'
            || (int) $template->object_type !== (int) ($input['object_type'] ?? 0)) {
            throw new FireberrySendException('template_unavailable');
        }

        if ($template->mapping_health === FireberryTemplate::HEALTH_BROKEN) {
            throw new FireberrySendException('mapping_broken', 409, ['issues' => $template->mapping_issues ?? []]);
        }

        $recordId = strtolower(trim((string) ($input['record_id'] ?? '')));
        if (! FireberryAvailability::isGuid($recordId)) {
            throw new FireberrySendException('invalid_record');
        }

        $channel = in_array($input['channel'] ?? null, self::CHANNELS, true) ? $input['channel'] : FillLink::CHANNEL_COPY;
        // Refused before anything happens: no link, no trial started.
        if ($channel === FillLink::CHANNEL_SMS && ! FireberrySms::available($connection->workspace_id)) {
            throw new FireberrySendException('sms_unavailable', 422);
        }
        // A send to oneself goes to the signed-in person's own address, whatever the component sent.
        $recipient = $channel === FillLink::CHANNEL_SELF
            ? $this->selfRecipient($identity)
            : $this->recipient((array) ($input['recipient'] ?? []), $channel);
        $state = $this->entitlement->state($connection);
        $isTest = $this->isTest($channel, $state, $identity, $recipient);
        // Only before the trial is a test free (and capped); afterwards it is
        // a preview that never writes to the card, but its document counts.
        $freeTest = $isTest && $state === FireberryEntitlement::PRE_TRIAL;
        $trialStarted = false;

        if ($freeTest) {
            // Checked again under the connection lock, where the link is made.
            $this->assertTestLeft($connection, $state);
        } elseif ($isTest) {
            if (! $this->entitlement->canSendReal($state)) {
                throw new FireberrySendException('locked', 402);
            }

            if (! $this->entitlement->hasRoomToSend($connection)) {
                throw new FireberrySendException('limit_reached', 402);
            }
        } else {
            if ($state === FireberryEntitlement::PRE_TRIAL) {
                $trialStarted = $this->trials->start($connection, ['template' => $template->starter_key, 'channel' => $channel]) !== null;
                $connection->refresh();
                $state = $this->entitlement->state($connection);
            }

            if (! $this->entitlement->canSendReal($state)) {
                throw new FireberrySendException('locked', 402);
            }

            if (! $this->entitlement->hasRoomToSend($connection)) {
                throw new FireberrySendException('limit_reached', 402);
            }
        }

        [$values, $policies] = $this->values($template, (array) ($input['card'] ?? []));

        $create = fn (): array => $this->links->create($form, [
            'channel' => $channel,
            'is_test' => $isTest,
            'recipient' => $recipient,
            'values' => $values,
            'policies' => $policies,
            'external_ref' => array_filter([
                'partner' => PartnerConnection::PARTNER_FIREBERRY,
                'connection_id' => (int) $connection->id,
                'template_id' => (int) $template->id,
                'object_type' => (int) $template->object_type,
                'record_id' => $recordId,
                'label' => isset($input['record_label']) ? mb_substr(trim((string) $input['record_label']), 0, 200) : null,
                'account_id' => $this->accountId($input),
            ], fn ($value) => $value !== null && $value !== ''),
            'sender' => [
                'fireberry_identity_id' => $identity->id,
                'user_id' => $identity->user_id,
                'name' => $identity->displayName(),
                'source' => FillLink::SOURCE_FIREBERRY,
            ],
            'entitled' => ! $freeTest,
        ]);

        // Two free tests sent at once never both take the last place, and a
        // trial a concurrent real send started ends the free tests: both are
        // decided again under the connection's lock.
        $created = $freeTest
            ? DB::transaction(function () use ($connection, $create): array {
                $locked = PartnerConnection::query()->lockForUpdate()->findOrFail($connection->id);
                $this->assertTestLeft($locked, $this->entitlement->state($locked));

                return $create();
            })
            : $create();

        /** @var FillLink $link */
        $link = $created['link'];
        $delivery = $this->deliver($link, $created['url'], $channel, $recipient, $identity, (string) $form->title, $connection, $state);

        PartnerConnections::make()->markFirst($connection, 'first_send_at');
        FireberryTemplate::query()->whereKey($template->id)->update(['last_used_at' => now()]);

        Log::info('fireberry.send', [
            'connection_id' => $connection->id, 'fill_link' => $link->id, 'channel' => $channel,
            'test' => $isTest, 'trial_started' => $trialStarted, 'delivered' => $delivery['delivered'],
        ]);

        return [
            'fill_link' => FillLinkPresenter::present($link->fresh()),
            'url' => $created['url'],
            'whatsapp_url' => $delivery['whatsapp_url'] ?? null,
            'delivery' => $delivery,
            'refused_values' => array_keys($created['refused']),
            'trial_started' => $trialStarted,
            'entitlement' => $this->entitlement->summary($connection->fresh()),
        ];
    }

    /**
     * @return array{0: array<string,string>, 1: array<string,string>} values and when-known policies, by form field
     */
    private function values(FireberryTemplate $template, array $card): array
    {
        $values = [];
        $policies = [];

        foreach ((array) ($template->mapping['entries'] ?? []) as $entry) {
            if (! is_array($entry) || ! isset($entry['field'], $entry['fb_field'])
                || in_array($entry['status'] ?? 'ok', ['fireberry_field_missing', 'form_field_missing'], true)) {
                continue;
            }

            $source = ($entry['target'] ?? 'self') === 'account' ? (array) ($card['account'] ?? []) : (array) ($card['self'] ?? []);
            $raw = $source[$entry['fb_field']] ?? null;

            if (($entry['transform']['kind'] ?? null) === 'checkbox_to_option') {
                $raw = $raw !== null && $raw !== '' && (string) $raw === (string) ($entry['transform']['when_true'] ?? '') ? 'true' : null;
            } elseif (in_array($entry['fb_type'] ?? null, ['date', 'dateTime'], true) && is_string($raw)) {
                $raw = substr(trim($raw), 0, 10);
            }

            if (! is_scalar($raw) || trim((string) $raw) === '') {
                continue;
            }

            $values[(string) $entry['field']] = (string) $raw;
            $policies[(string) $entry['field']] = (string) ($entry['when_known'] ?? FillLink::MODE_CONFIRM);
        }

        return [$values, $policies];
    }

    /** @return array{name: ?string, phone: ?string, email: ?string} */
    private function recipient(array $recipient, string $channel): array
    {
        $name = trim((string) ($recipient['name'] ?? ''));
        $phone = PhoneNumber::parse(is_string($recipient['phone'] ?? null) ? $recipient['phone'] : null);
        $email = strtolower(trim((string) ($recipient['email'] ?? '')));
        $email = filter_var($email, FILTER_VALIDATE_EMAIL) ? $email : null;

        if (in_array($channel, [FillLink::CHANNEL_SMS, FillLink::CHANNEL_WHATSAPP_ME], true) && $phone === null) {
            throw new FireberrySendException('phone_required');
        }

        if ($channel === FillLink::CHANNEL_EMAIL && $email === null) {
            throw new FireberrySendException('email_required');
        }

        return ['name' => $name !== '' ? mb_substr($name, 0, 120) : null, 'phone' => $phone?->e164, 'email' => $email];
    }

    /**
     * A test is the QR before the trial or a send to oneself, recognised on
     * the server (by channel, and by the signed-in person's own email), never
     * because a component says so. An address counts only where it is where
     * the link goes: a WhatsApp, an SMS or a copied link reaches whoever it
     * is sent to, whatever email the card holds.
     */
    private function isTest(string $channel, string $state, FireberryIdentity $identity, array $recipient): bool
    {
        if ($channel === FillLink::CHANNEL_SELF) {
            return true;
        }

        if ($channel === FillLink::CHANNEL_QR && $state === FireberryEntitlement::PRE_TRIAL) {
            return true;
        }

        return $channel === FillLink::CHANNEL_EMAIL
            && $recipient['email'] !== null && $recipient['email'] === strtolower((string) $identity->email);
    }

    /** @return array{name: ?string, phone: null, email: string} */
    private function selfRecipient(FireberryIdentity $identity): array
    {
        $email = strtolower(trim((string) $identity->email));
        if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new FireberrySendException('email_required');
        }

        $name = trim($identity->displayName());

        return ['name' => $name !== '' ? mb_substr($name, 0, 120) : null, 'phone' => null, 'email' => $email];
    }

    private function assertTestLeft(PartnerConnection $connection, string $state): void
    {
        if (! $this->entitlement->canSendTest($connection, $state)) {
            throw new FireberrySendException('tests_exhausted', 402, ['cap' => FireberryEntitlement::testCap()]);
        }
    }

    private function accountId(array $input): ?string
    {
        $id = strtolower(trim((string) ($input['card']['account_id'] ?? '')));

        return FireberryAvailability::isGuid($id) ? $id : null;
    }

    /** @return array<string, mixed> */
    private function deliver(
        FillLink $link,
        string $url,
        string $channel,
        array $recipient,
        FireberryIdentity $identity,
        string $formTitle,
        PartnerConnection $connection,
        string $state,
    ): array {
        $sender = $identity->displayName();
        $name = $recipient['name'];

        if ($channel === FillLink::CHANNEL_SMS) {
            return $this->deliverSms($link, $url, $recipient, $sender, $formTitle, $connection, $state);
        }

        if ($channel === FillLink::CHANNEL_EMAIL || ($channel === FillLink::CHANNEL_SELF && $recipient['email'] !== null)) {
            Mail::to($recipient['email'])->queue(new FillLinkInvitationMail($link, $url, $formTitle, $sender, (string) $identity->email));
            $this->markSent($link);

            return ['channel' => $channel, 'delivered' => true];
        }

        if ($channel === FillLink::CHANNEL_WHATSAPP_ME) {
            $text = trans($name ? 'fireberry.send.whatsapp' : 'fireberry.send.whatsapp_no_name', [
                'name' => $name ? (string) strtok($name, ' ') : '', 'form' => $formTitle, 'url' => $url,
            ]);
            $this->markSent($link);

            return [
                'channel' => $channel,
                'delivered' => true,
                'whatsapp_url' => 'https://wa.me/' . ltrim((string) $recipient['phone'], '+') . '?text=' . rawurlencode($text),
            ];
        }

        if ($channel === FillLink::CHANNEL_COPY) {
            $this->markSent($link);
        }

        return ['channel' => $channel, 'delivered' => $channel !== FillLink::CHANNEL_QR];
    }

    private function deliverSms(FillLink $link, string $url, array $recipient, string $sender, string $formTitle, PartnerConnection $connection, string $state): array
    {
        // The allowance is the trial's own: spent only while the trial is what
        // supplies the plan, never once the workspace pays.
        $trial = $state === FireberryEntitlement::TRIAL ? $this->entitlement->runningTrial($connection) : null;
        $spentTrialSms = false;

        if ($trial !== null && ! $link->is_test) {
            if (! $this->trials->spendSms($trial)) {
                $link->forceFill(['status' => FillLink::STATUS_CANCELLED, 'cancelled_at' => now()])->save();
                throw new FireberrySendException('sms_allowance', 402);
            }
            $spentTrialSms = true;
        }

        $body = trans($recipient['name'] ? 'fireberry.send.sms' : 'fireberry.send.sms_no_name', [
            'name' => $recipient['name'] ? (string) strtok((string) $recipient['name'], ' ') : '',
            'sender' => $sender,
            'form' => $formTitle,
            'url' => $url,
        ]);

        try {
            $result = MessageDispatcher::make()->send(new OutboundMessage(
                to: PhoneNumber::parse($recipient['phone']),
                channel: OutboundMessage::CHANNEL_SMS,
                body: $body,
                context: ['fill_link_id' => $link->id],
                purpose: OutboundMessage::PURPOSE_INVITATION,
                expiresAt: $link->expires_at?->toImmutable(),
            ), (int) $link->workspace_id);
        } catch (Throwable $exception) {
            report($exception);
            $result = null;
        }

        if ($result === null || ! $result->accepted) {
            if ($spentTrialSms) {
                $this->trials->refundSms($trial);
            }

            return [
                'channel' => FillLink::CHANNEL_SMS,
                'delivered' => false,
                'error_code' => $result?->errorCode ?? 'delivery_exception',
                'message' => trans('fireberry.send.errors.sms_failed'),
            ];
        }

        $this->markSent($link);

        return ['channel' => FillLink::CHANNEL_SMS, 'delivered' => true];
    }

    private function markSent(FillLink $link): void
    {
        FillLink::query()->whereKey($link->id)->where('status', FillLink::STATUS_CREATED)
            ->update(['status' => FillLink::STATUS_SENT, 'sent_at' => now()]);
    }
}
