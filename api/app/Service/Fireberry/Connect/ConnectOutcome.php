<?php

namespace App\Service\Fireberry\Connect;

use App\Models\Fireberry\FireberryIdentity;
use App\Models\Partners\PartnerConnection;

/**
 * How a sign-in from Fireberry ended.
 *
 *  - `connected`: a session can be issued for `identity`;
 *  - `pending_approval`: the person proved their email but joins an
 *    organization someone else connected, and waits for that owner;
 *  - `choose_workspace`: an existing Formy user administers several
 *    workspaces; they pick one and finish with `finishToken`.
 */
final class ConnectOutcome
{
    public const CONNECTED = 'connected';
    public const PENDING_APPROVAL = 'pending_approval';
    public const CHOOSE_WORKSPACE = 'choose_workspace';

    /**
     * @param list<array{id:int, name:string, icon:?string}> $workspaces
     */
    public function __construct(
        public readonly string $status,
        public readonly ?FireberryIdentity $identity = null,
        public readonly ?PartnerConnection $connection = null,
        public readonly bool $createdAccount = false,
        public readonly array $workspaces = [],
        public readonly ?string $finishToken = null,
        public readonly ?string $attemptId = null,
    ) {
    }

    public function hasSession(): bool
    {
        return $this->identity !== null && in_array($this->status, [self::CONNECTED, self::PENDING_APPROVAL], true);
    }
}
