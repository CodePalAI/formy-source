<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Http\Requests\Employees\EmployeeEventIndexRequest;
use App\Models\Employees\EmployeeEvent;
use App\Models\Workspace;
use App\Service\Employees\CasePresenter;
use Illuminate\Http\JsonResponse;

/** The activity log (contract §2.14), newest first, 50 a page. */
class EmployeeEventController extends Controller
{
    public const PER_PAGE = 50;

    public function index(EmployeeEventIndexRequest $request, Workspace $workspace): JsonResponse
    {
        $caseId = $request->validated('case_id');

        $page = EmployeeEvent::query()
            ->where('workspace_id', $workspace->id)
            ->when($caseId !== null, fn ($q) => $q->where('case_id', (int) $caseId))
            ->with(['actor:id,name', 'case:id,full_name'])
            ->orderByDesc('created_at')->orderByDesc('id')
            ->paginate(self::PER_PAGE);

        return response()->json([
            'data' => collect($page->items())->map(fn (EmployeeEvent $event) => [
                'id' => $event->id,
                'action' => $event->action,
                'actor' => [
                    'type' => $event->actor_type,
                    'name' => match ($event->actor_type) {
                        EmployeeEvent::ACTOR_USER => $event->actor?->name,
                        EmployeeEvent::ACTOR_HIRE => $event->case?->full_name,
                        default => null,
                    },
                ],
                'subject_type' => $event->subject_type,
                'subject_id' => $event->subject_id,
                'meta' => CasePresenter::object($event->meta),
                'created_at' => CasePresenter::iso($event->created_at),
                'case' => $event->case ? ['id' => $event->case->id, 'full_name' => $event->case->full_name] : null,
            ])->values()->all(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
        ]);
    }
}
