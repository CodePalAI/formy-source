<?php

namespace App\Models\Messaging;

use Illuminate\Database\Eloquent\Model;

/**
 * A WhatsApp business-scoped user ID's keyed hash and the phone fingerprint it
 * was last seen with. See the migration for why it exists.
 */
class WhatsappUserId extends Model
{
    protected $table = 'messaging_whatsapp_user_ids';

    protected $fillable = ['user_id_hash', 'recipient_hash'];
}
