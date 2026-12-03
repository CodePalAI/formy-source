<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * After-purchase sends for CashCow stores.
 *
 * A rule (automation) says which form a paying customer receives and when. An
 * order is remembered minimally — enough to show "order 1234, דנה, ₪189" in the
 * activity and to never act on it twice — and each order × rule gets exactly
 * one dispatch row, enforced by a unique index, whichever of the event nudge
 * and the poller saw the order first.
 *
 * The send itself is an ordinary one-recipient Bulk Send, marked with
 * `origin = 'cashcow'` so Bulk Send's own history leaves it out; its recipient
 * row carries the opened and completed timestamps the activity shows.
 * Contact details are not stored here: they are read from CashCow when sending
 * and live on that recipient row, like any other Bulk Send's.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('cashcow_automations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('cashcow_store_id')->constrained('cashcow_stores')->cascadeOnDelete();
            $table->foreignId('form_id')->constrained('forms')->cascadeOnDelete();

            // fill | sign — Bulk Send's two modes.
            $table->string('mode', 8)->default('fill');
            // active | paused
            $table->string('status', 12)->default('active');
            $table->string('pause_reason', 40)->nullable();
            $table->timestamp('paused_at')->nullable();

            // CashCow order statuses that trigger a send (4 = שולם by default).
            $table->json('statuses');
            // { ids: [], names: [] } — empty means every order.
            $table->json('product_filter')->nullable();
            // order datum key => form field id
            $table->json('field_map')->nullable();
            $table->boolean('send_sms')->default(false);
            $table->unsignedInteger('delay_minutes')->default(0);

            // The form revision the merchant reviewed the mapping against. A
            // sign rule pauses when the form changes, as the external signing
            // API refuses an unexpected revision.
            $table->unsignedInteger('form_revision')->default(0);

            // Orders placed before this moment are never sent anything.
            $table->timestamp('enabled_at');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['cashcow_store_id', 'status']);
        });

        Schema::create('cashcow_orders', function (Blueprint $table) {
            $table->id();
            $table->foreignId('cashcow_store_id')->constrained('cashcow_stores')->cascadeOnDelete();
            $table->unsignedBigInteger('cashcow_order_id');
            $table->unsignedSmallInteger('status');
            $table->decimal('total', 12, 2)->nullable();
            $table->string('customer_name')->nullable();
            $table->timestamp('ordered_at')->nullable();
            // [{ id, name, qty }]
            $table->json('products')->nullable();
            // event | poll
            $table->string('source', 8);
            $table->timestamp('last_seen_at');
            $table->timestamps();

            $table->unique(['cashcow_store_id', 'cashcow_order_id']);
            $table->index(['cashcow_store_id', 'ordered_at']);
        });

        Schema::create('cashcow_order_dispatches', function (Blueprint $table) {
            $table->id();
            $table->foreignId('cashcow_order_id')->constrained('cashcow_orders')->cascadeOnDelete();
            $table->foreignId('cashcow_automation_id')->constrained('cashcow_automations')->cascadeOnDelete();

            // queued | sending | sent | completed_on_store | skipped | failed
            $table->string('status', 20)->default('queued');
            $table->string('reason', 40)->nullable();
            $table->foreignId('bulk_send_id')->nullable()->constrained('bulk_sends')->nullOnDelete();
            $table->foreignId('bulk_send_recipient_id')->nullable()->constrained('bulk_send_recipients')->nullOnDelete();
            $table->unsignedSmallInteger('attempts')->default(0);
            $table->text('last_error')->nullable();
            $table->timestamp('scheduled_for');
            $table->timestamp('sent_at')->nullable();
            $table->timestamps();

            $table->unique(['cashcow_order_id', 'cashcow_automation_id']);
            $table->index(['status', 'scheduled_for']);
        });

        Schema::table('cashcow_stores', function (Blueprint $table) {
            // { at, by, version } — the merchant's statement that customers
            // agreed to service SMS about their orders. Cleared on disconnect.
            $table->json('sms_attestation')->nullable()->after('permissions');
            $table->timestamp('orders_polled_at')->nullable()->after('account_refreshed_at');
        });

        Schema::table('bulk_sends', function (Blueprint $table) {
            // Who started the batch when it was not a person on the Bulk Send
            // screen: `cashcow` for an after-purchase send. Null for everything
            // Bulk Send itself creates.
            $table->string('origin', 20)->nullable()->after('mode');
            // { store_name, store_email, order_number } for the invitation copy.
            $table->json('origin_context')->nullable()->after('origin');
            // email | sms — a fill invite always goes by email; `sms` adds a text.
            $table->string('delivery_channel', 12)->nullable()->after('origin_context');
            $table->index('origin');
        });

        Schema::table('bulk_send_recipients', function (Blueprint $table) {
            // The SMS leg of a fill invite: accepted, refused and why, masked number.
            $table->json('phone_delivery')->nullable()->after('error');
        });
    }

    public function down(): void
    {
        Schema::table('bulk_send_recipients', function (Blueprint $table) {
            $table->dropColumn('phone_delivery');
        });

        Schema::table('bulk_sends', function (Blueprint $table) {
            $table->dropIndex(['origin']);
            $table->dropColumn(['origin', 'origin_context', 'delivery_channel']);
        });

        Schema::table('cashcow_stores', function (Blueprint $table) {
            $table->dropColumn(['sms_attestation', 'orders_polled_at']);
        });

        Schema::dropIfExists('cashcow_order_dispatches');
        Schema::dropIfExists('cashcow_orders');
        Schema::dropIfExists('cashcow_automations');
    }
};
