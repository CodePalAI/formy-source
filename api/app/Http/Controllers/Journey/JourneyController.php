<?php

namespace App\Http\Controllers\Journey;

use App\Http\Controllers\Controller;
use App\Http\Requests\Journey\ContextRequest;
use App\Http\Requests\Journey\EventsRequest;
use App\Http\Requests\Journey\ReplayRequest;
use App\Service\Journey\JourneyActor;
use App\Service\Journey\JourneyCollector;
use App\Service\Journey\JourneyReplayStore;

class JourneyController extends Controller
{
    public function context(ContextRequest $request, JourneyCollector $collector)
    {
        $context = $collector->create($request);

        return response()->json($context, $context['policy']['enabled'] ? 200 : 403)->header('Cache-Control', 'no-store');
    }

    public function events(EventsRequest $request, JourneyCollector $collector, JourneyActor $actor)
    {
        $collector->events($request->validated(), $actor->resolve($request));

        return response()->json(['ok' => true, 'policy' => $collector->policy()], 202)->header('Cache-Control', 'no-store');
    }

    public function replay(ReplayRequest $request, JourneyReplayStore $store, JourneyActor $actor)
    {
        $store->store($request->validated(), $actor->resolve($request));

        return response()->json(['ok' => true], 202);
    }
}
