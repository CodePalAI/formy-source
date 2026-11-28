<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('google_sheets_destinations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained()->cascadeOnDelete();
            $table->foreignId('oauth_id')->constrained('oauth_providers')->cascadeOnDelete();
            $table->string('spreadsheet_id', 200);
            $table->text('spreadsheet_name');
            $table->timestamps();
            $table->unique(['workspace_id', 'oauth_id', 'spreadsheet_id'], 'google_sheets_destinations_scope_unique');
            $table->index('oauth_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('google_sheets_destinations');
    }
};
