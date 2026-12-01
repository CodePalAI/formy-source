<?php

namespace App\Models\AnnualReport;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One entry of a request's event log (2.3.2, 2.4.5): who did what, when (the
 * server's clock), from where, chained to the entry before it and
 * authenticated with the signing-evidence key. Append-only: written by
 * {@see \App\Services\AnnualReport\AnnualReportEventLog} and never updated.
 */
class AnnualReportEvent extends Model
{
    public const UPDATED_AT = null;

    public const ACTOR_REPRESENTATIVE = 'representative';
    public const ACTOR_SIGNER = 'signer';
    public const ACTOR_SYSTEM = 'system';

    protected $fillable = [
        'annual_report_request_id',
        'seq',
        'type',
        'actor',
        'actor_user_id',
        'occurred_at',
        'ip',
        'user_agent',
        'meta',
        'prev_hash',
        'hash',
        'mac_key_id',
        'mac',
    ];

    protected function casts(): array
    {
        return [
            'seq' => 'integer',
            'actor_user_id' => 'integer',
            'meta' => 'array',
        ];
    }

    protected static function booted(): void
    {
        // The log is evidence. An update would leave a row whose hash no
        // longer describes it, which the verifier would then report as
        // tampering by us.
        static::updating(function () {
            throw new \LogicException('Annual report events are append-only.');
        });
    }

    public function request(): BelongsTo
    {
        return $this->belongsTo(AnnualReportRequest::class, 'annual_report_request_id');
    }
}
