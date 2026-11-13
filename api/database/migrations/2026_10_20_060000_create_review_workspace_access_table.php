<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The workspaces "עין שנייה" is open for, one row each (`php artisan
 * review:access`). Deliberately a table and not an account feature flag or a
 * plan feature: both are inputs to the native entitlement seal, and opening a
 * pilot for one customer must not need a re-seal. Deleting a row closes the
 * screen and deletes nothing it produced.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('review_workspace_access', function (Blueprint $table) {
            $table->foreignId('workspace_id')->primary()->constrained()->cascadeOnDelete();
            $table->foreignId('enabled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('enabled_at')->nullable();
            $table->string('note', 255)->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('review_workspace_access');
    }
};
