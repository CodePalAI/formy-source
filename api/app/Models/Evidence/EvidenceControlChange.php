<?php

namespace App\Models\Evidence;

class EvidenceControlChange extends EvidenceModel
{
    public const ACTION_RELEASE_HOLD = 'release_hold';
    public const ACTION_RETENTION_SHORTENING = 'retention_shortening';
    public const ACTION_MINIMUM_LOWERING = 'minimum_lowering';
    public const ACTION_KEY_CHANGE = 'key_change';
    public const ACTION_TRUST_CHANGE = 'trust_change';
    public const ACTION_ALGORITHM_CHANGE = 'algorithm_change';
    public const ACTION_POLICY_CHANGE = 'policy_change';
    public const ACTION_RAISE_MINIMUM = 'raise_minimum';

    /** Recorded when executed; never proposed through the change flow. */
    public const ACTION_PAUSE = 'pause';

    public const ACTION_RESUME = 'resume';

    public const SAFETY_REDUCING_ACTIONS = [
        self::ACTION_RELEASE_HOLD,
        self::ACTION_RETENTION_SHORTENING,
        self::ACTION_MINIMUM_LOWERING,
        self::ACTION_KEY_CHANGE,
        self::ACTION_TRUST_CHANGE,
        self::ACTION_ALGORITHM_CHANGE,
        self::ACTION_POLICY_CHANGE,
    ];
    public const SAFETY_INCREASING_ACTIONS = [self::ACTION_RAISE_MINIMUM];
    public const RECORD_ONLY_ACTIONS = [self::ACTION_KEY_CHANGE, self::ACTION_TRUST_CHANGE, self::ACTION_ALGORITHM_CHANGE, self::ACTION_POLICY_CHANGE];

    public const STATUS_PROPOSED = 'proposed';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_EXECUTED = 'executed';
    public const STATUS_CANCELLED = 'cancelled';
    public const STATUS_EXPIRED = 'expired';
    public const STATUS_FAILED = 'failed';

    public const PAUSE_REASON_CODES = ['incident', 'suspected_key_compromise', 'plane_fault', 'legal_request', 'maintenance', 'drill', 'other'];

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'scope' => 'array',
            'parameters' => 'array',
            'approvers' => 'array',
            'result' => 'array',
            'proposed_by' => 'integer',
            'executed_by' => 'integer',
            'required_approvals' => 'integer',
            'not_before' => 'immutable_datetime',
            'expires_at' => 'immutable_datetime',
            'executed_at' => 'immutable_datetime',
        ];
    }
}
