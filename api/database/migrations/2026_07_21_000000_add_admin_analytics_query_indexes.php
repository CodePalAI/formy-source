<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->index('created_at', 'users_created_at_index');
        });

        Schema::table('forms', function (Blueprint $table) {
            $table->index('created_at', 'forms_created_at_index');
        });

        Schema::table('form_submissions', function (Blueprint $table) {
            $table->index(['status', 'created_at'], 'form_submissions_status_created_at_index');
        });

        Schema::table('subscriptions', function (Blueprint $table) {
            $table->index('created_at', 'subscriptions_created_at_index');
            $table->index('ends_at', 'subscriptions_ends_at_index');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropIndex('users_created_at_index');
        });

        Schema::table('forms', function (Blueprint $table) {
            $table->dropIndex('forms_created_at_index');
        });

        Schema::table('form_submissions', function (Blueprint $table) {
            $table->dropIndex('form_submissions_status_created_at_index');
        });

        Schema::table('subscriptions', function (Blueprint $table) {
            $table->dropIndex('subscriptions_created_at_index');
            $table->dropIndex('subscriptions_ends_at_index');
        });
    }
};
