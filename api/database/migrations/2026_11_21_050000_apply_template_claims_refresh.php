<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

return new class () extends Migration {
    private const FILE = 'data/forms/templates/content-refresh-2026-11-21.json';

    public function up(): void
    {
        $this->runCommand([]);
    }

    public function down(): void
    {
        $this->runCommand(['--rollback' => true]);
    }

    private function runCommand(array $options): void
    {
        $output = new BufferedOutput();
        $status = Artisan::call(
            ApplyTemplateContentCommand::class,
            ['file' => resource_path(self::FILE)] + $options,
            $output,
        );

        foreach (preg_split('/\R/', trim($output->fetch())) ?: [] as $line) {
            if ($line !== '') {
                Log::info("Template content refresh: {$line}");
            }
        }

        if ($status !== 0) {
            throw new RuntimeException('formy:apply-template-content failed for ' . self::FILE . '; see the log.');
        }
    }
};
