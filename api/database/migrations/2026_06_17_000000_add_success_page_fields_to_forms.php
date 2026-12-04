<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    /**
     * Run the migrations.
     *
     * Formy: richer post-submission "thank you" page. `success_template`
     * selects a visual preset (icon + layout + confetti default); the two
     * `success_cta_*` columns hold an optional next-step call-to-action button.
     * Existing forms default to the `success` preset so they pick up the new
     * check-mark visual automatically (cosmetic only — copy is unchanged).
     *
     * @return void
     */
    public function up()
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->string('success_template')->default('success');
            $table->string('success_cta_text')->nullable();
            $table->string('success_cta_url', 2000)->nullable();
        });
    }

    /**
     * Reverse the migrations.
     *
     * @return void
     */
    public function down()
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn(['success_template', 'success_cta_text', 'success_cta_url']);
        });
    }
};
