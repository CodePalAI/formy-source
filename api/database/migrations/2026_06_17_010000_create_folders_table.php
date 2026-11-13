<?php

use App\Models\Workspace;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Dashboard redesign — form folders.
 *
 * Workspace-scoped containers that let a creator organise forms into named,
 * colour-coded groups. A form belongs to at most one folder (see the
 * `folder_id` column added to `forms` in the sibling migration). Deleting a
 * folder nulls the forms' `folder_id` rather than cascading the forms away.
 */
return new class () extends Migration {
    public function up(): void
    {
        Schema::create('folders', function (Blueprint $table) {
            $table->id();
            $table->foreignIdFor(Workspace::class, 'workspace_id')
                ->constrained()
                ->cascadeOnDelete();
            $table->string('name', 80);
            // Token name (e.g. `brand`, `amber`) resolved to a palette on the
            // client — stored as a short string so the palette can evolve
            // without a migration.
            $table->string('color', 32)->default('brand');
            $table->unsignedInteger('position')->default(0);
            $table->timestamps();

            $table->index(['workspace_id', 'position']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('folders');
    }
};
