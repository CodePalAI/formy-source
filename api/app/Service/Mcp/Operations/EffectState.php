<?php

namespace App\Service\Mcp\Operations;

enum EffectState: string
{
    case Pending = 'pending';
    case Leased = 'leased';
    case Sending = 'sending';
    case Accepted = 'accepted';
    case Delivered = 'delivered';
    case Succeeded = 'succeeded';
    case Failed = 'failed';
    case Cancelled = 'cancelled';
    case Uncertain = 'uncertain';

    public function terminal(): bool
    {
        return ! in_array($this, [self::Pending, self::Leased, self::Sending], true);
    }

    public function receiptState(): string
    {
        return match ($this) {
            self::Pending => 'queued',
            self::Leased, self::Sending => 'running',
            default => $this->value,
        };
    }
}
