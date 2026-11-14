<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('mcp_operations', function (Blueprint $table): void {
            $table->uuid('subject_operation_id')->nullable()->index('mcp_operations_subject_index');
            $table->foreign('subject_operation_id')->references('id')->on('mcp_operations')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('mcp_operations', function (Blueprint $table): void {
            $table->dropForeign(['subject_operation_id']);
            $table->dropIndex('mcp_operations_subject_index');
            $table->dropColumn('subject_operation_id');
        });
    }
};
