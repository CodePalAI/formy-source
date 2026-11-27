<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->unsignedInteger('security_revision')->default(1);
        });
        Schema::table('user_workspace', function (Blueprint $table): void {
            $table->unsignedInteger('authorization_revision')->default(1);
        });
    }

    public function down(): void
    {
        Schema::table('user_workspace', fn (Blueprint $table) => $table->dropColumn('authorization_revision'));
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('security_revision'));
    }
};
