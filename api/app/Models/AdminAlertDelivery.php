<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use LogicException;

final class AdminAlertDelivery extends Model
{
    public $incrementing = false;

    protected $keyType = 'string';

    protected $guarded = ['*'];

    protected $hidden = ['intent_hash'];

    protected function casts(): array
    {
        return [
            'dispatches' => 'integer',
            'last_dispatched_at' => 'immutable_datetime',
            'attempted_at' => 'immutable_datetime',
            'completed_at' => 'immutable_datetime',
            'expires_at' => 'immutable_datetime',
            'retain_until' => 'immutable_datetime',
            'erased_at' => 'immutable_datetime',
        ];
    }

    protected static function booted(): void
    {
        self::updating(static function (self $delivery): void {
            if ($delivery->isDirty(['id', 'intent_hash', 'expires_at', 'retain_until'])
                || ($delivery->isDirty('alert_id') && $delivery->alert_id !== null)
                || ($delivery->getRawOriginal('attempted_at') !== null && $delivery->isDirty('attempted_at'))) {
                throw new LogicException('A native notification attempt cannot be rebound.');
            }
        });
        self::deleting(static function (): never {
            throw new LogicException('Native notification tombstones must be retained.');
        });
    }
}
