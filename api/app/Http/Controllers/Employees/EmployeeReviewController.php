<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Http\Requests\Employees\EmployeeReviewQueueRequest;
use App\Http\Requests\Employees\RejectEmployeeItemRequest;
use App\Models\Workspace;
use App\Service\Employees\EmployeeReview;
use App\Service\Employees\EmployeeScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The review queue and the decisions on one item (contract §2.6, §2.8). */
class EmployeeReviewController extends Controller
{
    public function __construct(
        private EmployeeReview $review,
        private EmployeeScope $scope,
    ) {
    }

    public function queue(EmployeeReviewQueueRequest $request, Workspace $workspace): JsonResponse
    {
        return response()->json($this->review->queue($workspace, $request->validated()));
    }

    public function approve(Request $request, Workspace $workspace, string $case, string $item): JsonResponse
    {
        $model = $this->scope->case($workspace, $case);

        return response()->json($this->review->approve($model, $this->scope->item($model, $item), EmployeeScope::user($request)));
    }

    public function reject(RejectEmployeeItemRequest $request, Workspace $workspace, string $case, string $item): JsonResponse
    {
        $model = $this->scope->case($workspace, $case);

        return response()->json($this->review->reject(
            $model,
            $this->scope->item($model, $item),
            EmployeeScope::user($request),
            (string) $request->validated('reason'),
            $request->validated('notify'),
        ));
    }

    public function reopen(Request $request, Workspace $workspace, string $case, string $item): JsonResponse
    {
        $model = $this->scope->case($workspace, $case);

        return response()->json($this->review->reopen($model, $this->scope->item($model, $item), EmployeeScope::user($request)));
    }
}
