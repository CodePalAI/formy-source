<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->json('document_template')->nullable();
        });
        Schema::create('form_document_sources', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('form_id')->constrained()->cascadeOnDelete();
            $table->string('disk', 64);
            $table->unsignedBigInteger('byte_length');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('form_document_sources');
        Schema::table('forms', function (Blueprint $table) {
            $table->dropColumn('document_template');
        });
    }
};
