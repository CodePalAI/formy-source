<?php

namespace App\Models\Email;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;

/**
 * An immutable snapshot of a template.
 *
 * Append-only: rolling back writes a *new* version whose content matches an old
 * one, rather than deleting the versions in between. The history of what was
 * sent is part of the record — "we reverted this on the 3rd" is a fact someone
 * will need, and a rollback that erased its own evidence would destroy it.
 */
class EmailTemplateVersion extends Model
{
    protected $fillable = [
        'email_template_id',
        'version',
        'content',
        'body_format',
        'category',
        'advertising_label_enabled',
        'trigger_key',
        'status',
        'note',
        'changed_by',
    ];

    protected $casts = [
        'content' => 'array',
        'advertising_label_enabled' => 'boolean',
        'version' => 'integer',
    ];

    public function template()
    {
        return $this->belongsTo(EmailTemplate::class, 'email_template_id');
    }

    public function author()
    {
        return $this->belongsTo(User::class, 'changed_by');
    }
}
