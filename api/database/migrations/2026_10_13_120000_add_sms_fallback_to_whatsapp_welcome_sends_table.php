<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The welcome's SMS fallback, on the welcome row itself.
 *
 * A number that is not on WhatsApp (Meta 131026) can be sent the same
 * tutorial once by SMS, when the account gave it under the welcome_v2
 * notice. The SMS belongs to the same welcome, so it lives on the same row:
 * one welcome per account, ever, by whichever channel reached them.
 * `sms_status` stays null for every welcome that never needed it.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('whatsapp_welcome_sends', function (Blueprint $table) {
            $table->string('sms_status', 20)->nullable();
            $table->string('sms_reason', 40)->nullable();
            $table->unsignedSmallInteger('sms_attempts')->default(0);
            $table->timestamp('sms_due_at')->nullable();
            $table->timestamp('sms_sent_at')->nullable();
            $table->foreignId('sms_delivery_id')->nullable()->constrained('messaging_deliveries')->nullOnDelete();
            $table->index(['sms_status', 'sms_due_at']);
        });
    }

    public function down(): void
    {
        Schema::table('whatsapp_welcome_sends', function (Blueprint $table) {
            $table->dropIndex(['sms_status', 'sms_due_at']);
            $table->dropConstrainedForeignId('sms_delivery_id');
            $table->dropColumn(['sms_status', 'sms_reason', 'sms_attempts', 'sms_due_at', 'sms_sent_at']);
        });
    }
};
