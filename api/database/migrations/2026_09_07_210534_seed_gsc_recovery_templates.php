<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;

return new class () extends Migration {
    public function up(): void
    {
        $status = Artisan::call(SeedLocalTemplatesCommand::class, [
            '--only' => 'health-declaration-form-template,form-135',
        ]);

        if ($status !== 0) {
            throw new RuntimeException('GSC recovery template seeding failed.');
        }
    }

    public function down(): void
    {
        // The seed cannot distinguish a pre-existing or subsequently edited row.
    }
};
