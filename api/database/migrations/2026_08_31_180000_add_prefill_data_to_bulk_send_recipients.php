<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The values this particular recipient's copy of the form opens with.
 *
 * A batch used to be able to say who a document went to and nothing about what
 * it said, so "send each client their own agreement" — different package,
 * different monthly fee, same contract — could not be expressed at all. Owners
 * either sent one identical document to everyone or built the batch by hand,
 * one recipient at a time.
 *
 * Stored per recipient rather than per batch because that is the whole point:
 * the batch is the thing they share, and this is the thing they do not.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('bulk_send_recipients', function (Blueprint $table) {
            $table->json('prefill_data')->nullable()->after('phone');
        });
    }

    public function down(): void
    {
        Schema::table('bulk_send_recipients', function (Blueprint $table) {
            $table->dropColumn('prefill_data');
        });
    }
};
