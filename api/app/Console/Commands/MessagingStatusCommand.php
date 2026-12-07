<?php

namespace App\Console\Commands;

use App\Models\Messaging\MessagingDelivery;
use App\Services\Messaging\MessageDispatcher;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

class MessagingStatusCommand extends Command
{
    protected $signature = 'formy:messaging-status {--delivery= : Inspect one delivery ledger UUID}';

    protected $description = 'Inspect local messaging readiness or a persisted delivery without sending anything';

    public function handle(): int
    {
        if ($this->option('delivery') !== null) {
            $id = (string) $this->option('delivery');
            if (! Str::isUuid($id)) {
                $this->error('--delivery must be a ledger UUID.');

                return self::FAILURE;
            }
            $delivery = MessagingDelivery::where('uuid', $id)->first();
            if ($delivery === null) {
                $this->error('Delivery not found.');

                return self::FAILURE;
            }
            $this->table(['Delivery', 'Provider', 'Status', 'Provider ID', 'Error code'], [[
                $delivery->uuid, $delivery->provider, $delivery->status,
                $delivery->provider_message_id ?? '-', $delivery->error_code ?? '-',
            ]]);

            return self::SUCCESS;
        }

        $dispatcher = MessageDispatcher::make();
        $rows = [];
        foreach (['sms', 'whatsapp'] as $channel) {
            $rows[] = [
                $channel,
                $dispatcher->providerName($channel),
                $dispatcher->canDeliver($channel)
                    ? ($channel === 'sms' && config('messaging.channels.sms.all_workspaces', false)
                        ? 'enabled for eligible paid workspaces' : 'enabled for pilot')
                    : 'unavailable',
            ];
        }
        $this->table(['Channel', 'Provider', 'Local readiness'], $rows);
        $this->table(['Lane', 'Local readiness'], [
            ['Account welcome lane', $dispatcher->accountWelcomeReady()
                ? 'ready (sent only while the welcome mode is live)' : 'unavailable'],
        ]);
        $this->table(['Prerequisite', 'Configured'], [
            ['Pilot workspace IDs', config('messaging.pilot_workspace_ids', []) !== [] ? 'yes' : 'no'],
            ['SMS released to all paid workspaces', config('messaging.channels.sms.all_workspaces', false) ? 'yes' : 'no'],
            ['Micropay token', filled(config('messaging.micropay.api_token')) ? 'yes' : 'no'],
            ['Micropay sender approval', config('messaging.micropay.sender_approved', false) ? 'yes' : 'no'],
            ['Meta access token', filled(config('messaging.meta.access_token')) ? 'yes' : 'no'],
            ['Meta App Secret', filled(config('messaging.meta.app_secret')) ? 'yes' : 'no'],
            ['Meta webhook verification token', filled(config('messaging.meta.verify_token')) ? 'yes' : 'no'],
            ['Meta production WABA ID', filled(config('messaging.meta.waba_id')) ? 'yes' : 'no'],
            ['Meta production phone-number ID', filled(config('messaging.meta.phone_number_id')) ? 'yes' : 'no'],
            ['Meta sender readiness', config('messaging.meta.sender_ready', false) ? 'yes' : 'no'],
            ['Meta invitation template', filled(config('messaging.meta.invitation_template')) ? 'yes' : 'no'],
            ['Meta welcome template', filled(config('messaging.meta.welcome_template')) ? 'yes' : 'no'],
            ['Meta authentication enabled', config('messaging.meta.authentication_enabled', false) ? 'yes' : 'no'],
            ['Meta authentication template TTL', (string) config('messaging.meta.authentication_ttl_seconds', 60).' seconds'],
            ['Meta authentication template TTL confirmed', config('messaging.meta.authentication_ttl_confirmed', false) ? 'yes' : 'no'],
        ]);
        $this->line('Local configuration only: this does not check provider authentication, approvals, balance or handset delivery.');

        return self::SUCCESS;
    }
}
