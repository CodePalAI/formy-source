<?php

namespace App\Models\Forms;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * One configured stage of a form's signing flow.
 *
 * Template-level: this describes who *will* be asked, not who *was*. The
 * instance-level counterpart is {@see FormSubmissionParticipant}, snapshotted
 * per submission so that editing the chain never rewrites the record of an
 * already-executed document.
 */
class FormSigningStep extends Model
{
    use HasFactory;

    /** Collects a legal signature. The only action metered against the plan. */
    public const ACTION_SIGN = 'sign';

    /** Records an approve/reject decision. Not a signature, not metered. */
    public const ACTION_APPROVE = 'approve';

    /** Records "I have read this". Receipt only. */
    public const ACTION_ACKNOWLEDGE = 'acknowledge';

    /** Receives a copy and is never asked for anything. */
    public const ACTION_CC = 'cc';

    public const ACTIONS = [
        self::ACTION_SIGN,
        self::ACTION_APPROVE,
        self::ACTION_ACKNOWLEDGE,
        self::ACTION_CC,
    ];

    /**
     * How the invitation travels.
     *
     * Email is the identity and is always held, so these choose the delivery
     * pipe rather than replacing the address. In Israel that distinction is
     * the whole point: recipients answer WhatsApp and let mail sit, but the
     * OTP, the outcome announcement and the evidence record all still key on
     * the address.
     */
    public const CHANNEL_EMAIL = 'email';
    public const CHANNEL_SMS = 'sms';
    public const CHANNEL_WHATSAPP = 'whatsapp';

    public const CHANNELS = [
        self::CHANNEL_EMAIL,
        self::CHANNEL_SMS,
        self::CHANNEL_WHATSAPP,
    ];

    /** Channels that need a phone number and a configured provider. */
    public const PHONE_CHANNELS = [
        self::CHANNEL_SMS,
        self::CHANNEL_WHATSAPP,
    ];

    public function usesPhone(): bool
    {
        return in_array($this->delivery_channel, self::PHONE_CHANNELS, true);
    }

    /** Recipient configured once, on the form. */
    public const ASSIGNMENT_FIXED = 'fixed';

    /** Recipient read from an email answer on the submission itself. */
    public const ASSIGNMENT_FROM_FIELD = 'from_field';

    /**
     * The person this particular document was sent to.
     *
     * Exists so a form can be addressed without the owner first building a
     * routing chain. A bulk send knows who each copy is for and says so
     * explicitly; on the ordinary public path there is no such context, so the
     * step falls back to the respondent's own email answer.
     *
     * The alternative — demanding a `from_field` step wired to an email
     * question before a form may be sent to anybody — made every plain form
     * unsendable and read to owners as "configure a signature round to send a
     * form", which is not a thing anyone means to do.
     */
    public const ASSIGNMENT_RECIPIENT = 'recipient';

    public const ASSIGNMENT_MODES = [
        self::ASSIGNMENT_FIXED,
        self::ASSIGNMENT_FROM_FIELD,
        self::ASSIGNMENT_RECIPIENT,
    ];

    protected $fillable = [
        'form_id',
        'routing_order',
        'action',
        'assignment_mode',
        'assigned_email',
        'assigned_name',
        'assigned_field_id',
        'assigned_locale',
        'delivery_channel',
        'assigned_phone',
        'assigned_phone_field_id',
        'label',
        'can_request_changes',
        'require_identity_verification',
        'is_optional',
        'stamp',
        'hidden_field_ids',
        'reminder_after_hours',
        'expires_after_hours',
    ];

    protected $attributes = [
        'is_optional' => false,
        // Matches the column default so a freshly built step reads the same as
        // a reloaded one. Without this, code branching on the channel behaves
        // differently before and after a refresh — and the safe-looking branch
        // is the one that silently skips messaging.
        'delivery_channel' => self::CHANNEL_EMAIL,
        'require_identity_verification' => false,
    ];

    public function getRequireIdentityVerificationAttribute($value): bool
    {
        return (bool) $value;
    }

    protected static function booted(): void
    {
        static::creating(function (self $step) {
            $step->require_identity_verification = $step->require_identity_verification;
        });

        static::saving(function (self $step) {
            if ($step->action === self::ACTION_SIGN && $step->form) {
                \App\Services\Signing\SigningDocumentPolicy::assertSupported($step->form);
            }
        });
    }

    protected function casts(): array
    {
        return [
            'routing_order' => 'integer',
            'can_request_changes' => 'boolean',
            'require_identity_verification' => 'boolean',
            'is_optional' => 'boolean',
            'hidden_field_ids' => 'array',
            'reminder_after_hours' => 'integer',
            'expires_after_hours' => 'integer',
        ];
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function participants(): HasMany
    {
        return $this->hasMany(FormSubmissionParticipant::class);
    }

    /**
     * The step as the signing builder reads and writes it (`GET` and `PUT
     * /open/forms/{id}/signing-steps`).
     *
     * One shape for both, and for the assistant: a round it proposes is
     * compared against the round the builder loads, key for key, before the
     * owner's confirmation writes it.
     *
     * @return array<string, mixed>
     */
    public function toConfigurationArray(): array
    {
        return [
            'id' => $this->id,
            'routing_order' => $this->routing_order,
            'action' => $this->action,
            'assignment_mode' => $this->assignment_mode,
            'assigned_email' => $this->assigned_email,
            'assigned_name' => $this->assigned_name,
            'assigned_field_id' => $this->assigned_field_id,
            'assigned_locale' => $this->assigned_locale,
            'delivery_channel' => $this->delivery_channel,
            'assigned_phone' => $this->assigned_phone,
            'assigned_phone_field_id' => $this->assigned_phone_field_id,
            'label' => $this->label,
            'can_request_changes' => (bool) $this->can_request_changes,
            'require_identity_verification' => (bool) $this->require_identity_verification,
            'is_optional' => $this->isOptional(),
            'stamp' => $this->stampMode(),
            'reminder_after_hours' => $this->reminder_after_hours,
            'expires_after_hours' => $this->expires_after_hours,
        ];
    }

    /**
     * Does this step ask its signer for a company stamp under the signature?
     *
     * 'off', 'optional' or 'required'. Only a signature step can: an approval
     * or a copy has nothing to stamp. Whether the owner's plan still includes
     * it is decided where the signer meets it, so a downgrade turns it back
     * into an ordinary signature without rewriting the step.
     */
    public function stampMode(): string
    {
        return $this->action === self::ACTION_SIGN
            ? \App\Services\Signature\SignatureStamps::normalizeMode($this->stamp)
            : \App\Services\Signature\SignatureStamps::MODE_OFF;
    }

    /**
     * Is this step skipped when its address field is left blank?
     *
     * Only a step addressed from a form field can be optional: a fixed address
     * and the batch recipient are always there, so there is nothing to skip on.
     * Read through the mode as well as the flag so a stale flag on a step that
     * was later switched to a fixed address can never drop a signer.
     */
    public function isOptional(): bool
    {
        return (bool) $this->is_optional && $this->assignment_mode === self::ASSIGNMENT_FROM_FIELD;
    }

    /**
     * Does completing this step consume a signed-submission credit?
     *
     * Only a real signature is metered. Approvals, acknowledgements and cc
     * recipients are free, which is what makes a three-manager approval chain
     * affordable on a mid tier while a three-signature chain is not.
     */
    public function isMetered(): bool
    {
        return $this->action === self::ACTION_SIGN;
    }

    /**
     * Does this step require the participant to do anything at all?
     *
     * `cc` recipients are informational: they are created, emailed and
     * immediately terminal, and the chain never waits on them.
     */
    public function requiresAction(): bool
    {
        return $this->action !== self::ACTION_CC;
    }
}
