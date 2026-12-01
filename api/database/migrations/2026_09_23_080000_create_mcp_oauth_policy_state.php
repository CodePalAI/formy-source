<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::create('mcp_oauth_policy_state', function (Blueprint $table) {
            $table->string('id', 20)->primary();
            $table->text('issuer');
            $table->text('resource');
            $table->unsignedInteger('policy_version');
            $table->unsignedBigInteger('revision');
            $table->string('phase', 20);
            $table->text('profile_fingerprints');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mcp_oauth_policy_state');
    }
};
