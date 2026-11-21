<?php

namespace App\Models\Email;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One instruction in a journey.
 *
 * Four types, and no more. A step language rich enough to express anything is
 * a programming language an admin has to debug through a web form; these four
 * cover every scenario Make.com was running and leave the interesting logic in
 * code where it can be tested.
 */
class EmailAutomationStep extends Model
{
    use HasFactory;

    /** Do nothing for N minutes. */
    public const TYPE_WAIT = 'wait';

    /** Send a template, if the step's conditions still hold. */
    public const TYPE_SEND = 'send';

    /** Continue only if the conditions hold; otherwise end the run. */
    public const TYPE_CONDITION = 'condition';

    /** End the run here. Explicit, so a journey's end is visible in the list. */
    public const TYPE_EXIT = 'exit';

    public const TYPES = [
        self::TYPE_WAIT,
        self::TYPE_SEND,
        self::TYPE_CONDITION,
        self::TYPE_EXIT,
    ];

    protected $fillable = [
        'email_automation_id',
        'position',
        'type',
        'template_key',
        'wait_minutes',
        'conditions',
    ];

    protected $casts = [
        'conditions' => 'array',
        'position' => 'integer',
        'wait_minutes' => 'integer',
    ];

    public function automation(): BelongsTo
    {
        return $this->belongsTo(EmailAutomation::class, 'email_automation_id');
    }

    public function template(): ?EmailTemplate
    {
        if ($this->template_key === null) {
            return null;
        }

        return EmailTemplate::query()->where('key', $this->template_key)->first();
    }

    /**
     * A one-line description for the builder's step list.
     */
    public function summary(): string
    {
        return match ($this->type) {
            self::TYPE_WAIT => __('המתנה של :minutes דקות', ['minutes' => $this->wait_minutes]),
            self::TYPE_SEND => __('שליחת :template', ['template' => $this->template_key]),
            self::TYPE_CONDITION => __('בדיקת תנאי'),
            self::TYPE_EXIT => __('סיום'),
            default => $this->type,
        };
    }
}
