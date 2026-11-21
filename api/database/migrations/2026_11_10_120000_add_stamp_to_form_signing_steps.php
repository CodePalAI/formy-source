<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Lets a signature step ask its signer for a company stamp under the
 * signature ("חתימה וחותמת"): optional or required.
 *
 * Null is the default and means no stamp, so every existing step keeps
 * today's behaviour. The value is snapshotted onto each participant when
 * the round starts, like the step's other rules, so changing the step
 * mid-round never changes what someone already invited is asked for.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('form_signing_steps', function (Blueprint $table) {
            $table->string('stamp', 16)->nullable()->after('is_optional');
        });
    }

    public function down(): void
    {
        Schema::table('form_signing_steps', function (Blueprint $table) {
            $table->dropColumn('stamp');
        });
    }
};
