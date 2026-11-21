<?php

namespace App\Service\Employees;

use App\Http\Requests\Employees\EmployeeCaseRequest;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

/**
 * The confirmed bulk import (contract §2.7): each row is checked on its own,
 * the good ones become files (and, if asked, are sent their link) and the
 * bad ones come back with their errors, by their 0-based position.
 */
class EmployeeBulkImport
{
    private const ROW_FIELDS = ['full_name', 'id_number', 'phone', 'email', 'contract_type_id', 'start_date', 'site', 'hourly_rate', 'role'];

    public function __construct(
        private EmployeeCases $cases,
        private EmployeeSending $sending,
    ) {
    }

    /**
     * @param list<array<string, mixed>> $rows
     * @return array{created: list<int>, skipped: list<array{row: int, errors: array<string, list<string>>}>, sent: int, failed_sends: int}
     */
    public function store(Workspace $workspace, User $user, array $rows, ?string $send, ?string $batch): array
    {
        $rules = EmployeeCaseRequest::caseRules((int) $workspace->id, false, false);
        $messages = EmployeeCaseRequest::caseMessages();
        $attributes = (array) trans('employees.attributes');
        $batch = filled($batch) ? trim((string) $batch) : null;

        $created = [];
        $skipped = [];
        $seen = [];
        $sent = 0;
        $failed = 0;

        foreach (array_values($rows) as $index => $row) {
            $row = array_intersect_key(is_array($row) ? $row : [], array_flip(self::ROW_FIELDS));
            $validator = Validator::make($row, $rules, $messages, $attributes);
            if ($validator->fails()) {
                $skipped[] = ['row' => $index, 'errors' => $validator->errors()->toArray()];

                continue;
            }

            $data = EmployeeCaseRequest::normalise($validator->validated());
            if (isset($seen[$data['id_number']])) {
                $skipped[] = ['row' => $index, 'errors' => ['id_number' => [trans('employees.bulk.duplicate_in_batch')]]];

                continue;
            }
            $seen[$data['id_number']] = true;

            try {
                $case = $this->cases->create($workspace, $user, $data, 'bulk', $batch);
            } catch (HttpResponseException) {
                $skipped[] = ['row' => $index, 'errors' => ['id_number' => [trans('employees.validation.duplicate_id')]]];

                continue;
            }
            $created[] = $case->id;

            if ($send !== null) {
                try {
                    $result = $this->sending->send($case, $user, $send);
                    if ($result['delivery']['status'] === 'failed') {
                        $failed++;
                    } else {
                        $sent++;
                    }
                } catch (ValidationException) {
                    $failed++;
                }
            }
        }

        return ['created' => $created, 'skipped' => $skipped, 'sent' => $sent, 'failed_sends' => $failed];
    }
}
