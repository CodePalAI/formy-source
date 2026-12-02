<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;

return new class () extends Migration {
    public function up(): void
    {
        $status = Artisan::call(SeedLocalTemplatesCommand::class, [
            '--only' => 'rental-extension-addendum-form-template',
        ]);

        if ($status !== 0) {
            throw new RuntimeException('Rental extension addendum template seeding failed.');
        }
    }

    public function down(): void
    {
        // Preserve pre-existing editorial rows and any changes made after seeding.
    }
};
