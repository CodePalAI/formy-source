<?php

namespace App\Listeners\Email;

use App\Events\Models\UserCreated;
use App\Service\Email\EmailEventBus;
use Illuminate\Contracts\Queue\ShouldQueue;

/**
 * Announces `user.registered` to the email engine.
 *
 * Replaced the Make.com webhook that used to do this. The listener is now
 * almost nothing, which is the point: deciding whether to send, what to send
 * and when belongs to the automation, not to the thing that noticed a user
 * appeared.
 */
class AnnounceUserRegistered implements ShouldQueue
{
    /**
     * Wait for the transaction. `User::create()` fires its event while the
     * transaction is still open, so without this a rollback further down would
     * leave a worker opening a welcome journey for a user that does not exist.
     */
    public $afterCommit = true;

    public function __construct(private readonly EmailEventBus $events)
    {
    }

    public function handle(UserCreated $event): void
    {
        $this->events->dispatch('user.registered', $event->user);
    }
}
