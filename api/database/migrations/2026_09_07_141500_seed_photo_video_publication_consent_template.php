<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;

return new class () extends Migration {
    public function up(): void
    {
        $status = Artisan::call(SeedLocalTemplatesCommand::class, [
            '--only' => 'photo-video-publication-consent-form-template',
        ]);

        if ($status !== 0) {
            throw new RuntimeException('Photo and video publication consent template seeding failed.');
        }
    }

    public function down(): void
    {
        // An insert-only seed cannot distinguish a pre-existing editorial row.
        // Keep the template and any subsequent edits on rollback.
    }
};
