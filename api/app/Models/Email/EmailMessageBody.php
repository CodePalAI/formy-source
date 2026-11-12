<?php

namespace App\Models\Email;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * The rendered contents of one sent email.
 *
 * Deliberately inert: no scopes, no accessors that reformat. Whatever is here
 * is what left the building, and a model that tidied it up would make the
 * record a paraphrase of the email rather than the email.
 *
 * Nothing renders this except the admin message inspector, and it does so in a
 * sandboxed frame. HTML written by a template author — or by a third-party
 * Mailable — is not trusted markup, and the storage layer is not the place to
 * decide it is safe.
 */
class EmailMessageBody extends Model
{
    protected $table = 'email_message_bodies';

    protected $fillable = [
        'email_message_id',
        'html',
        'text',
        'truncated',
        'bytes',
    ];

    protected function casts(): array
    {
        return [
            'truncated' => 'boolean',
            'bytes' => 'integer',
        ];
    }

    public function message(): BelongsTo
    {
        return $this->belongsTo(EmailMessage::class, 'email_message_id');
    }
}
