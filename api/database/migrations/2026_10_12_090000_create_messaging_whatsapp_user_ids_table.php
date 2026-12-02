<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Which phone a WhatsApp business-scoped user ID (BSUID) belongs to.
 *
 * Meta adds a BSUID (`user_id`, e.g. `IL.1349…`) to every messages webhook. A
 * user who adopts a WhatsApp username stops sending their phone number once
 * neither side has messaged the other for 30 days, so a later "הסר" can arrive
 * with the BSUID alone. Each webhook that carries both teaches this table the
 * pair, and the BSUID-only event is then applied to that phone.
 *
 * Hashes only: `user_id_hash` is RecipientConsent::userIdFingerprint() and
 * `recipient_hash` is RecipientConsent::fingerprint(), the key the delivery
 * ledger and the opt-out list already use. Meta issues a new BSUID when a user
 * changes number, so one BSUID never names two phones.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('messaging_whatsapp_user_ids', function (Blueprint $table) {
            $table->id();
            $table->char('user_id_hash', 64)->unique();
            $table->char('recipient_hash', 64);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('messaging_whatsapp_user_ids');
    }
};
