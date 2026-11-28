<?php

declare(strict_types=1);

namespace App\Models\Forms;

use App\Service\Plans\EntitlementWitness;
use App\Service\Plans\MessagingCreditReceipt;
use Illuminate\Database\Eloquent\Model;
use LogicException;
use RuntimeException;

final class SigningReminderPublication extends Model
{
    public const PENDING = 'pending';
    public const CLAIMED = 'claimed';
    public const ATTEMPT_STARTED = 'attempt_started';
    public const ACCEPTED = 'accepted';
    public const REFUSED = 'refused';
    public const UNKNOWN = 'unknown';
    public const CANCELLED = 'cancelled';
    public const EXPIRED = 'expired';

    public const TERMINAL = [self::ACCEPTED, self::REFUSED, self::UNKNOWN, self::CANCELLED, self::EXPIRED];

    private const ORIGIN = [
        'id', 'uuid', 'batch_uuid', 'actor_id', 'actor_security_revision', 'workspace_id',
        'form_id', 'submission_id', 'participant_id', 'form_revision', 'submission_revision',
        'signing_revision', 'routing_order', 'channel', 'recipient_binding', 'token_hash',
        'expires_at', 'renderer_fingerprint', 'authority',
    ];

    protected $guarded = ['*'];

    protected $visible = ['uuid', 'channel', 'state', 'created_at', 'completed_at'];

    protected $attributes = ['state' => self::PENDING];

    protected function casts(): array
    {
        return [
            'actor_id' => 'integer',
            'actor_security_revision' => 'integer',
            'workspace_id' => 'integer',
            'form_id' => 'integer',
            'submission_id' => 'integer',
            'participant_id' => 'integer',
            'form_revision' => 'integer',
            'submission_revision' => 'integer',
            'signing_revision' => 'integer',
            'routing_order' => 'integer',
            'authority' => 'encrypted',
            'envelope' => 'encrypted:array',
            'credit_receipt' => 'array',
            'outcome' => 'array',
            'expires_at' => 'immutable_datetime',
            'claimed_at' => 'immutable_datetime',
            'claim_expires_at' => 'immutable_datetime',
            'attempt_started_at' => 'immutable_datetime',
            'credit_refunded_at' => 'immutable_datetime',
            'completed_at' => 'immutable_datetime',
        ];
    }

    protected static function booted(): void
    {
        static::updating(function (self $publication): void {
            if ($publication->isDirty(self::ORIGIN)) {
                throw new LogicException('A reminder publication cannot change its origin.');
            }
            if ($publication->isDirty('envelope')
                && ($publication->envelope !== null || !in_array($publication->state, self::TERMINAL, true))) {
                throw new LogicException('A reminder envelope may only be erased at a terminal outcome.');
            }
            foreach (['attempt_started_at', 'credit_receipt', 'credit_refunded_at'] as $immutable) {
                if ($publication->getRawOriginal($immutable) !== null && $publication->isDirty($immutable)) {
                    throw new LogicException('A reminder attempt cannot replace its admitted charge or settlement.');
                }
            }
            if ($publication->getRawOriginal('attempt_started_at') !== null
                && $publication->isDirty(['provider', 'provider_binding', 'email_message_id', 'messaging_delivery_uuid'])) {
                throw new LogicException('A reminder attempt cannot replace its admitted provider or ledger.');
            }
            if ($publication->isDirty('state')) {
                $allowed = match ($publication->getRawOriginal('state')) {
                    self::PENDING => [self::CLAIMED, self::CANCELLED, self::EXPIRED],
                    self::CLAIMED => [self::PENDING, self::ATTEMPT_STARTED, self::REFUSED, self::CANCELLED, self::EXPIRED],
                    self::ATTEMPT_STARTED => [self::ACCEPTED, self::REFUSED, self::UNKNOWN],
                    self::UNKNOWN => [self::ACCEPTED, self::REFUSED],
                    default => [],
                };
                if (!in_array($publication->state, $allowed, true)) {
                    throw new LogicException('Invalid reminder publication transition.');
                }
            }
        });
    }

    public function save(array $options = [])
    {
        if (!parent::save($options)) {
            throw new RuntimeException('Reminder publication save was cancelled.');
        }

        return true;
    }

    public function witness(): EntitlementWitness
    {
        return EntitlementWitness::fromValue(json_decode($this->authority, false, 16, JSON_THROW_ON_ERROR));
    }

    public function creditReceipt(): ?MessagingCreditReceipt
    {
        return $this->credit_receipt === null ? null : MessagingCreditReceipt::fromArray($this->credit_receipt);
    }
}
