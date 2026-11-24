<?php

namespace App\Http\Requests\Employees;

use App\Models\Workspace;

/**
 * An employee-onboarding request's 422s in Hebrew, with each field called by
 * its name in the product (lang/he/employees.php `attributes`).
 */
trait EmployeeValidationNames
{
    /** @return array<string, string> */
    public function attributes(): array
    {
        return (array) trans('employees.attributes');
    }

    protected function workspace(): Workspace
    {
        $workspace = $this->route('workspace');
        abort_unless($workspace instanceof Workspace, 404);

        return $workspace;
    }
}
