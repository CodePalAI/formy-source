<?php

namespace App\Console\Commands;

use App\Models\Workspace;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Illuminate\Console\Command;

class MessagingConsentCommand extends Command
{
    protected $signature = 'formy:messaging-consent
        {workspace : Workspace ID}
        {phone : Recipient phone number}
        {--channel=whatsapp : sms or whatsapp}
        {--source= : Reference to the recipient permission, without private message content}
        {--revoke : Revoke this workspace permission}
        {--restore : Record fresh consent after an opt-out; revoke older workspace grants}';

    protected $description = 'Record or revoke recipient permission for transactional phone messaging';

    public function handle(RecipientConsent $consent): int
    {
        $workspaceId = (string) $this->argument('workspace');
        $channel = (string) $this->option('channel');
        $phone = PhoneNumber::parse((string) $this->argument('phone'));
        if (! ctype_digit($workspaceId) || ! Workspace::whereKey((int) $workspaceId)->exists()) {
            $this->error('An existing workspace ID is required.');

            return self::FAILURE;
        }
        if (! OutboundMessage::isChannel($channel) || ! $phone || ! $phone->supportsChannel($channel)) {
            $this->error('Provide a valid recipient phone for sms or whatsapp.');

            return self::FAILURE;
        }
        if ($this->option('revoke') && $this->option('restore')) {
            $this->error('Choose either revocation or fresh consent, not both.');

            return self::FAILURE;
        }

        if ($this->option('revoke')) {
            $consent->revoke((int) $workspaceId, $phone, $channel);
            $this->info('Workspace permission revoked for '.$phone->masked().'.');

            return self::SUCCESS;
        }

        $source = trim((string) $this->option('source'));
        if ($source === '' || mb_strlen($source) > 200) {
            $this->error('--source must reference actual recipient permission (1-200 characters). A saved contact is not consent.');

            return self::FAILURE;
        }

        $consent->grant((int) $workspaceId, $phone, $channel, $source, (bool) $this->option('restore'));
        $this->info('Permission recorded for '.$phone->masked().'; sending still requires rollout, plan and channel eligibility.');

        return self::SUCCESS;
    }
}
