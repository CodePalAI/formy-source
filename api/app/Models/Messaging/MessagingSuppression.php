<?php

namespace App\Models\Messaging;

use Illuminate\Database\Eloquent\Model;

class MessagingSuppression extends Model
{
    protected $fillable = ['channel', 'recipient_hash', 'last_opt_out_at', 'cleared_at'];

    protected function casts(): array
    {
        return ['last_opt_out_at' => 'immutable_datetime', 'cleared_at' => 'immutable_datetime'];
    }

    public function isActive(): bool
    {
        return $this->last_opt_out_at !== null
            && ($this->cleared_at === null || $this->last_opt_out_at->greaterThan($this->cleared_at));
    }
}
