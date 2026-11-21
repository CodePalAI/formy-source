<?php

namespace App\Service\Morning\Partner;

use App\Models\Morning\MorningConnection;
use App\Models\User;
use App\Notifications\Morning\MorningAccountConnectedNotification;
use App\Notifications\Morning\MorningAccountDisconnectedNotification;
use Illuminate\Support\Facades\Notification;
use Throwable;

/**
 * Security emails when a Morning account is connected or disconnected. Each
 * fires at most once per connection, and a failure to queue one leaves it
 * unsent rather than marked sent, so a retried callback sends it.
 *
 * On connect, the Morning account's own address hears about it too when it is
 * not one of the workspace admins: approving an email is all it takes to
 * connect, and nothing at Morning's end ties the approval to the Formy user
 * who asked. The owner of the account is told which workspace and who asked,
 * so a connection they did not mean to allow does not go unnoticed.
 */
class MorningPartnerNotifier
{
    public function connected(MorningConnection $connection): void
    {
        $key = 'morning:partner:notified-connected:' . $connection->id;

        if (!MorningDurableCache::store()->add($key, 1, now()->addDays(30))) {
            return;
        }

        try {
            $this->sendConnected($connection);
        } catch (Throwable $e) {
            MorningDurableCache::store()->forget($key);

            throw $e;
        }
    }

    private function sendConnected(MorningConnection $connection): void
    {
        $workspace = $connection->workspace;

        if ($workspace === null) {
            return;
        }

        $admins = $workspace->owners()->get();
        $requester = $connection->creator;

        if ($admins->isNotEmpty()) {
            Notification::send($admins, new MorningAccountConnectedNotification(
                $connection,
                $requester?->name,
                $workspace->name,
            ));
        }

        $morningEmail = (string) $connection->morning_email;
        $adminEmails = $admins->map(fn (User $admin) => mb_strtolower(trim((string) $admin->email)))->all();

        if ($morningEmail !== '' && !in_array(mb_strtolower($morningEmail), $adminEmails, true)) {
            Notification::route('mail', $morningEmail)->notify(new MorningAccountConnectedNotification(
                $connection,
                $requester?->name,
                $workspace->name,
                requesterEmail: $requester?->email,
                toMorningAccount: true,
            ));
        }
    }

    public function disconnected(MorningConnection $connection, ?User $actor): void
    {
        if (!MorningDurableCache::store()->add('morning:partner:notified-disconnected:' . $connection->id, 1, now()->addDays(30))) {
            return;
        }

        $workspace = $connection->workspace;
        $admins = $workspace?->owners()->get();

        if ($workspace === null || $admins === null || $admins->isEmpty()) {
            return;
        }

        Notification::send($admins, new MorningAccountDisconnectedNotification(
            $connection,
            $actor?->name,
            $workspace->name,
        ));
    }
}
