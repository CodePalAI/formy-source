<?php

namespace App\Service\Auth;

use App\Models\User;
use App\Models\Workspace;

class CurrentActor
{
    public function __construct(
        private ?User $user = null,
        private ?Workspace $workspace = null,
    ) {
    }

    public function user(): ?User
    {
        return $this->user;
    }

    public function workspace(): ?Workspace
    {
        return $this->workspace;
    }

    public function hasUser(): bool
    {
        return $this->user instanceof User;
    }
}
