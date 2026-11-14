<?php

namespace App\Service\Employees;

use App\Http\Middleware\EnsureEmployeeOnboardingAccess;
use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeContractType;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\Request;

/**
 * Resolves the raw ids of an `employees/{workspace}/…` route. Every nested id
 * is looked up inside its workspace, and inside its case where it hangs off
 * one, so an id from another workspace or another hire's file is simply not
 * found (404), never a different record.
 */
class EmployeeScope
{
    public static function user(Request $request): User
    {
        $user = EnsureEmployeeOnboardingAccess::user($request);
        abort_if($user === null, 401);

        return $user;
    }

    /** A hire's file in this workspace; archived files are gone. */
    public function case(Workspace $workspace, string|int $id): EmployeeCase
    {
        $case = EmployeeCase::query()
            ->where('workspace_id', $workspace->id)
            ->whereNull('archived_at')
            ->find(self::id($id));
        abort_if($case === null, 404, trans('employees.not_found'));

        return $case;
    }

    public function item(EmployeeCase $case, string|int $id): EmployeeCaseItem
    {
        $item = EmployeeCaseItem::query()->where('case_id', $case->id)->with('documentType')->find(self::id($id));
        abort_if($item === null, 404, trans('employees.not_found'));
        $item->setRelation('case', $case);

        return $item;
    }

    public function page(EmployeeCase $case, string|int $id): EmployeeFilePage
    {
        $page = EmployeeFilePage::query()->where('case_id', $case->id)->find(self::id($id));
        abort_if($page === null, 404, trans('employees.not_found'));
        $page->setRelation('case', $case);

        return $page;
    }

    public function file(EmployeeCase $case, string $id): EmployeeFile
    {
        abort_unless(preg_match('/^[\da-fA-F]{8}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{12}$/', $id) === 1, 404);
        $file = EmployeeFile::query()
            ->where('workspace_id', $case->workspace_id)
            ->where('case_id', $case->id)
            ->find(strtolower($id));
        abort_if($file === null, 404, trans('employees.not_found'));
        $file->setRelation('case', $case);

        return $file;
    }

    public function documentType(Workspace $workspace, string|int $id): EmployeeDocumentType
    {
        $type = EmployeeDocumentType::query()->where('workspace_id', $workspace->id)->find(self::id($id));
        abort_if($type === null, 404, trans('employees.not_found'));

        return $type;
    }

    public function contractType(Workspace $workspace, string|int $id): EmployeeContractType
    {
        $type = EmployeeContractType::query()->where('workspace_id', $workspace->id)->find(self::id($id));
        abort_if($type === null, 404, trans('employees.not_found'));

        return $type;
    }

    private static function id(string|int $id): int
    {
        $id = (string) $id;
        abort_unless($id !== '' && ctype_digit($id) && strlen($id) <= 18, 404);

        return (int) $id;
    }
}
