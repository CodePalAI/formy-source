<?php

namespace App\Console\Commands\Evidence;

use App\Events\Evidence\EvidenceOperationalAlert;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use App\Services\Evidence\Roots\RootMirror;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Event;

class MirrorRoots extends Command
{
    protected $signature = 'evidence:mirror-roots';
    protected $description = 'Mirror public daily protected-evidence roots';

    public function handle(RootMirror $mirror, EvidencePlane $plane): int
    {
        $latest = $mirror->latest();
        $earliestInventory = EvidenceRequest::query()->whereNotNull('inventory_date')->min('inventory_date');
        $start = $latest
            ? Carbon::parse($latest['date'], 'UTC')->addDay()
            : ($earliestInventory ? Carbon::parse($earliestInventory, 'UTC') : now('UTC')->subDays(7));
        $floor = now('UTC')->subDays(7)->startOfDay();
        if ($start->lt($floor)) {
            $start = $floor;
        }
        $yesterday = now('UTC')->subDay()->startOfDay();
        $mirrored = 0;

        for ($day = $start->copy()->startOfDay(); $day->lte($yesterday); $day->addDay()) {
            $date = $day->format('Y-m-d');
            if ($mirror->get($date) !== null) {
                continue;
            }
            try {
                $response = $plane->root($date);
                $mirror->store($date, (string) ($response['root'] ?? ''));
                $mirrored++;
            } catch (PlaneException $exception) {
                if ($exception->errorCode === PlaneException::ERROR_NOT_READY) {
                    break;
                }
                throw $exception;
            }
        }

        if (now('UTC')->hour >= 6 && $mirror->get($yesterday->format('Y-m-d')) === null) {
            Event::dispatch(new EvidenceOperationalAlert('root_missing', ['date' => $yesterday->format('Y-m-d')]));
        }

        $this->info("Mirrored {$mirrored} roots.");
        return self::SUCCESS;
    }
}
