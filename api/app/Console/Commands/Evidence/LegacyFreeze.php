<?php

namespace App\Console\Commands\Evidence;

use App\Services\Evidence\Legacy\LegacyInventoryBuilder;
use Illuminate\Console\Command;

class LegacyFreeze extends Command
{
    protected $signature = 'evidence:legacy-freeze {--verify=}';
    protected $description = 'Freeze legacy signature evidence into a blinded inventory';

    public function handle(LegacyInventoryBuilder $builder): int
    {
        if ($id = $this->option('verify')) {
            $proof = $builder->proofForSubmission((int) $id);
            if ($proof === null) {
                $this->error('No legacy leaf found for that submission.');
                return self::FAILURE;
            }
            $this->line(json_encode($proof, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
            return self::SUCCESS;
        }

        $snapshot = $builder->freeze();
        if ($snapshot === null) {
            $this->info('No new legacy evidence above the signed watermark.');
            return self::SUCCESS;
        }

        $this->info("Signed legacy snapshot {$snapshot->id} with {$snapshot->tree_size} leaves.");
        return self::SUCCESS;
    }
}
