<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class () extends Migration {
    private const OLD_MAX_SUBMISSIONS_TEXT = 'This form has now reached the maximum number of allowed submissions and is now closed.';
    private const NEW_MAX_SUBMISSIONS_TEXT = 'הטופס הזה הגיע למספר התגובות המרבי ולכן נסגר.';
    private const OLD_EDIT_BUTTON_TEXT = 'Edit submission';
    private const NEW_EDIT_BUTTON_TEXT = 'עריכת תגובה';

    public function up(): void
    {
        if (! Schema::hasTable('forms')) {
            return;
        }

        if (Schema::hasColumn('forms', 'max_submissions_reached_text')) {
            DB::table('forms')
                ->where('max_submissions_reached_text', self::OLD_MAX_SUBMISSIONS_TEXT)
                ->update(['max_submissions_reached_text' => self::NEW_MAX_SUBMISSIONS_TEXT]);
        }

        if (Schema::hasColumn('forms', 'editable_submissions_button_text')) {
            DB::table('forms')
                ->where('editable_submissions_button_text', self::OLD_EDIT_BUTTON_TEXT)
                ->update(['editable_submissions_button_text' => self::NEW_EDIT_BUTTON_TEXT]);
        }

        Schema::table('forms', function (Blueprint $table) {
            $table->text('max_submissions_reached_text')
                ->nullable()
                ->default(self::NEW_MAX_SUBMISSIONS_TEXT)
                ->change();
            $table->text('editable_submissions_button_text')
                ->default(self::NEW_EDIT_BUTTON_TEXT)
                ->change();
        });
    }

    public function down(): void
    {
        Schema::table('forms', function (Blueprint $table) {
            $table->text('max_submissions_reached_text')
                ->nullable()
                ->default(self::OLD_MAX_SUBMISSIONS_TEXT)
                ->change();
            $table->text('editable_submissions_button_text')
                ->default(self::OLD_EDIT_BUTTON_TEXT)
                ->change();
        });
    }
};
