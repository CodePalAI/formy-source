<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Http\Requests\PartnerStatementRequest;
use App\Service\Partners\PartnerStatement;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;

/**
 * The monthly partner commission statement (Admin → שותפים), as JSON for the
 * admin view or as the CSV `formy:partner-statement --csv` prints. Read-only.
 */
class PartnerStatementController extends Controller
{
    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function show(PartnerStatementRequest $request, PartnerStatement $statement)
    {
        try {
            $report = $statement->report($request->month());
        } catch (InvalidArgumentException $exception) {
            throw ValidationException::withMessages(['month' => [$exception->getMessage()]]);
        }

        if ($request->wantsCsv()) {
            return response($statement->csv($report), 200, [
                'Content-Type' => 'text/csv; charset=UTF-8',
                'Content-Disposition' => 'attachment; filename="formy-partner-statement-'.$report['month'].'.csv"',
                'Cache-Control' => 'private, no-store',
            ]);
        }

        return response()->json($report)->header('Cache-Control', 'private, no-store');
    }
}
