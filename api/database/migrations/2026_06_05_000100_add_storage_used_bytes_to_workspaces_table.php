<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Adds a per-workspace total-storage counter (`storage_used_bytes`) used to
 * enforce the tier `workspace_storage_bytes` allotment.
 *
 * Only submission file uploads and signatures are metered (they live under
 * `forms/{id}/submissions/` and are fully attributable to a workspace via the
 * form). The counter is mutated atomically at file finalize/delete by
 * {@see \App\Service\Storage\WorkspaceStorageService} and can be rebuilt from
 * on-disk files via `php artisan storage:recalculate` for drift repair.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::table('workspaces', function (Blueprint $table) {
            $table->bigInteger('storage_used_bytes')->default(0)->after('settings');
        });
    }

    public function down(): void
    {
        Schema::table('workspaces', function (Blueprint $table) {
            $table->dropColumn('storage_used_bytes');
        });
    }
};
