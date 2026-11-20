<?php

namespace App\Service\Mcp\Auth;

use App\Models\User;

/** Policy input only; implementations are not authentication or operation approval. */
interface McpPolicyContext
{
    public function actor(): User;

    public function identifiers(): array;

    public function grants(): McpGrantSet;

    /** @return list<string> */
    public function scopeCeiling(): array;

    public function authorityFingerprint(): string;
}
