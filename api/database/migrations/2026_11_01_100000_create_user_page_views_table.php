<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Which page a signed-in person has open, and the pages before it.
 *
 * Written by the page heartbeat (`plugins/page-activity.client.js` →
 * `POST /user/page-activity`) and read only by the admin users console. One
 * row is one stretch of time one browser tab spent on one page: the heartbeat
 * extends `last_seen_at` while the tab stays put and opens a new row when it
 * moves, so a day of work is tens of rows, not a row a minute.
 *
 * `path` is the route *pattern* (`/forms/[slug]/edit`), never the address in
 * the bar: no form slug, token or query string is ever stored here.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('user_page_views', function (Blueprint $table) {
            $table->id();
            // History about a person; erasing the person erases it.
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // Random per browser tab, held in memory only. Lets two open tabs
            // keep separate rows instead of interleaving into one.
            $table->string('tab_id', 64)->nullable();
            $table->string('path', 255);
            $table->string('route', 120)->nullable();
            $table->timestamp('started_at');
            $table->timestamp('last_seen_at');

            $table->index(['user_id', 'last_seen_at']);
            $table->index('last_seen_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_page_views');
    }
};
