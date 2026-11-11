<?php

namespace App\Services\Messaging;

use App\Models\Messaging\AccountMessagingConsent;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

/**
 * Formy's permission to message its own account holder on WhatsApp.
 *
 * The permission comes from the notice the person was shown under the phone
 * field (`config/whatsapp_welcome.php`), not from a checkbox: the notice says
 * what will be sent, and only a notice that names the purpose grants it, on
 * the channels it names. One row per channel, each keeping the notice
 * version, so a later wording change never rewrites what an earlier person
 * agreed to, and WhatsApp-only consent never stands in for SMS.
 */
final class AccountConsent
{
    /** The registry entry for a notice key, or null when the key is not a published notice. */
    public function notice(mixed $version): ?array
    {
        if (! is_string($version) || $version === '') {
            return null;
        }

        $notice = config("whatsapp_welcome.notices.{$version}");

        return is_array($notice) && is_string($notice['text'] ?? null) ? $notice : null;
    }

    /** Whether the notice grants the purpose, and, when one is named, on that channel. */
    public function grants(mixed $version, string $purpose, ?string $channel = null): bool
    {
        return in_array($purpose, (array) ($this->notice($version)['purposes'] ?? []), true)
            && ($channel === null || in_array($channel, $this->channels($version), true));
    }

    /**
     * The channels a notice names. A registry entry from before channels were
     * listed meant WhatsApp, the only channel there was.
     *
     * @return list<string>
     */
    public function channels(mixed $version): array
    {
        $notice = $this->notice($version);
        if ($notice === null) {
            return [];
        }

        return array_values(array_filter(
            (array) ($notice['channels'] ?? [OutboundMessage::CHANNEL_WHATSAPP]),
            fn (mixed $channel) => is_string($channel) && OutboundMessage::isChannel($channel),
        ));
    }

    /**
     * Record consent for every channel the notice grants the welcome on. A
     * notice that grants nothing records nothing, so the number is kept but
     * never messaged. Answers with the WhatsApp row, which every welcome
     * notice includes.
     */
    public function record(
        User $user,
        PhoneNumber $phone,
        mixed $version,
        string $source,
        ?Request $request = null,
    ): ?AccountMessagingConsent {
        if (! $this->grants($version, AccountMessagingConsent::PURPOSE_ACCOUNT_WELCOME)
            || ! in_array($source, AccountMessagingConsent::SOURCES, true)) {
            return null;
        }

        $hash = RecipientConsent::fingerprint($phone);
        $request ??= request();
        $rows = [];

        foreach ($this->channels($version) as $channel) {
            $existing = $this->scoped(
                AccountMessagingConsent::query()->active()
                    ->where('user_id', $user->id)
                    ->where('purpose', AccountMessagingConsent::PURPOSE_ACCOUNT_WELCOME)
                    ->where('channel', $channel)
                    ->where('recipient_hash', $hash),
                $source === AccountMessagingConsent::SOURCE_ADMIN_TEST,
            )->first();
            if ($existing !== null) {
                $rows[$channel] = $existing;

                continue;
            }

            $rows[$channel] = AccountMessagingConsent::create([
                'user_id' => $user->id,
                'channel' => $channel,
                'purpose' => AccountMessagingConsent::PURPOSE_ACCOUNT_WELCOME,
                'recipient_hash' => $hash,
                'notice_version' => $version,
                'source' => $source,
                'ip' => $request?->ip(),
                'user_agent' => $request === null ? null : mb_substr((string) $request->userAgent(), 0, 500),
                'granted_at' => now(),
            ]);

            Log::info('messaging.account_consent.granted', [
                'user_id' => $user->id, 'notice' => $version, 'channel' => $channel, 'source' => $source, 'to' => $phone->masked(),
            ]);
        }

        if ($rows === []) {
            return null;
        }

        return $rows[OutboundMessage::CHANNEL_WHATSAPP] ?? reset($rows);
    }

    /** Withdraw every live permission the account holds, e.g. for a number it no longer uses. */
    public function revokeAll(User $user, string $reason): int
    {
        $revoked = AccountMessagingConsent::query()
            ->where('user_id', $user->id)
            ->whereNull('revoked_at')
            ->update(['revoked_at' => now(), 'revoked_reason' => mb_substr($reason, 0, 40)]);

        if ($revoked > 0) {
            Log::info('messaging.account_consent.revoked', ['user_id' => $user->id, 'reason' => $reason]);
        }

        return $revoked;
    }

    /**
     * The live permission for this number on this channel, if any.
     *
     * An admin's test send records its own permission (source `admin_test`)
     * so the ledger can show why the test was allowed. That row answers for
     * test sends only: it never stands in for the account holder's own
     * consent, so a staff member's real welcome still follows the notice
     * they were shown.
     */
    public function active(
        User $user,
        PhoneNumber $phone,
        string $purpose,
        bool $test = false,
        string $channel = OutboundMessage::CHANNEL_WHATSAPP,
    ): ?AccountMessagingConsent {
        return $this->scoped(
            AccountMessagingConsent::query()->active()
                ->where('user_id', $user->id)
                ->where('purpose', $purpose)
                ->where('channel', $channel)
                ->where('recipient_hash', RecipientConsent::fingerprint($phone)),
            $test,
        )->latest('granted_at')->first();
    }

    private function scoped($query, bool $test)
    {
        return $test
            ? $query->where('source', AccountMessagingConsent::SOURCE_ADMIN_TEST)
            : $query->where('source', '!=', AccountMessagingConsent::SOURCE_ADMIN_TEST);
    }
}
