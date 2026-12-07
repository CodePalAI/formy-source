<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A form with no colour scheme of its own is light, not "whatever the
 * respondent's operating system is".
 *
 * 'auto' was the column default, so a creator on a dark desktop opened the
 * editor to a dark form nobody had chosen — indistinguishable from a setting
 * they had picked themselves, and a surprise again when they shared the link
 * and a colleague on a light machine saw a different form. The scheme is a
 * design decision the owner should make, and 'auto' is still one of the three
 * choices in Customization for owners who want to defer it.
 *
 * Only the default moves. Existing rows keep the value they were saved with,
 * including the ones that say 'auto', because changing those would repaint
 * live forms that respondents are already using.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->string('dark_mode')->default('light')->change();
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->string('dark_mode')->default('auto')->change();
        });
    }
};
