<?php

namespace App\Http\Controllers\Employees;

use App\Http\Controllers\Controller;
use App\Http\Requests\Employees\PortalDraftRequest;
use App\Http\Requests\Employees\PortalSubmitRequest;
use App\Models\Employees\EmployeeCase;
use App\Service\Employees\CasePresenter;
use App\Service\Employees\PortalLinks;
use App\Service\Employees\PortalSubmission;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The hire's portal (contract §2.16). The token is the credential: an
 * unknown, expired or revoked one is a bare 404, and a fix link reaches only
 * its own item (403 for any other). File uploads are EmployeePortalFileController.
 */
class EmployeePortalController extends Controller
{
    public function __construct(
        private PortalLinks $links,
        private CasePresenter $presenter,
        private PortalSubmission $submission,
    ) {
    }

    public function show(Request $request, string $token): JsonResponse
    {
        return response()->json($this->presenter->portal($this->links->open($token, $request)));
    }

    public function contract(Request $request, string $token): JsonResponse
    {
        return response()->json($this->submission->contract($this->links->open($token, $request)));
    }

    public function draft(PortalDraftRequest $request): JsonResponse
    {
        $savedAt = $this->submission->draft($request->portalItem(), $request->validated('draft'));

        return response()->json(['saved_at' => CasePresenter::iso($savedAt)]);
    }

    public function submit(PortalSubmitRequest $request): JsonResponse
    {
        $link = $request->portalLink();
        $model = $this->submission->submit($request->portalItem(), $request->validated());

        $case = EmployeeCase::query()->with('items.documentType')->findOrFail($link->case_id);
        $model->setRelation('case', $case);

        return response()->json([
            'item' => $this->presenter->portalItem($model),
            'progress' => CasePresenter::handedIn($case->items),
            'completed' => $case->status === EmployeeCase::STATUS_COMPLETED,
        ]);
    }
}
