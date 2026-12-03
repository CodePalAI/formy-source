<?php

namespace App\Services\BatchFill;

use App\Models\User;

/**
 * The names of the members who created responses by batch fill, read once per
 * request or queued job: a page of responses names the same treasurer on
 * every row. Scoped, so a long-running worker never shows a name someone has
 * since changed.
 */
final class BatchFillCreatorNames
{
    /** @var array<int, ?string> */
    private array $names = [];

    public function get(int $userId): ?string
    {
        if (!array_key_exists($userId, $this->names)) {
            $this->names[$userId] = User::query()->whereKey($userId)->value('name');
        }

        return $this->names[$userId];
    }
}
