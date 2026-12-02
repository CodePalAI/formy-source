<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        foreach (['email_templates', 'email_template_versions'] as $tableName) {
            Schema::table($tableName, function (Blueprint $table) {
                $table->boolean('advertising_label_enabled')->default(true);
            });
        }
    }

    public function down(): void
    {
        foreach (['email_template_versions', 'email_templates'] as $tableName) {
            Schema::table($tableName, function (Blueprint $table) {
                $table->dropColumn('advertising_label_enabled');
            });
        }
    }
};
