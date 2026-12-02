<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

interface JwsSigner
{
    public function kid(): string;

    public function signInput(string $signingInput): string;
}
