<?php

namespace App\Http\Requests;

use App\Models\Forms\Form;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\SubmissionAttribution;
use App\Service\Forms\SubmissionArchiveWriter;
use App\Service\Forms\SubmissionExportQuery;
use App\Service\Forms\SubmissionExportRowMode;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class FormSubmissionExportRequest extends FormRequest
{
    public Form $form;

    public function __construct(Request $request)
    {
        $this->form = $request->route('form');
    }

    public function authorize(): bool
    {
        return $this->user()?->can('view', $this->form) ?? false;
    }

    /**
     * Formats where one row per line item means anything.
     *
     * A spreadsheet is a grid, so splitting a response across rows is how you
     * get a column you can filter and total. JSON already nests the entries,
     * and a PDF or an attachment archive is one file per response — there is
     * no row to split. Asking for it there is a mistake worth reporting rather
     * than quietly ignoring: an owner who thinks they exported one line per
     * budget item and did not would reconcile against the wrong file.
     */
    public const ITEM_ROW_FORMATS = ['csv', 'xlsx'];

    public function rules()
    {
        $validColumns = collect(array_merge(
            $this->form->properties,
            $this->form->removed_properties ?? []
        ))->pluck('id')->toArray();
        $validColumns[] = 'created_at';
        if ($this->form->enable_partial_submissions) {
            $validColumns[] = 'status';
        }
        // Campaign attribution columns live in `meta`, not in the form
        // properties, so they must be allowed explicitly or exporting a
        // visible attribution column fails validation.
        foreach (SubmissionAttribution::PARAMETERS as $parameter) {
            $validColumns[] = SubmissionAttribution::columnId($parameter);
        }
        // Formy batch fill: who created a response from the form's list.
        $validColumns[] = \App\Services\BatchFill\BatchFillProvenance::COLUMN_ID;

        return [
            'format' => ['sometimes', Rule::in(['csv', 'xlsx', 'json', 'pdf_zip', 'attachments_zip'])],
            // Formy batch fill: a ZIP of PDFs whose files are named by running
            // number and answer instead of one folder per response id.
            'pdf_names' => ['sometimes', Rule::in(SubmissionArchiveWriter::PDF_NAMES)],
            'search' => ['nullable', 'string', 'max:1000'],
            'status' => ['sometimes', Rule::in(['all', 'completed', 'partial'])],
            'payment_status' => ['sometimes', Rule::in(SubmissionExportQuery::PAYMENT_FILTERS)],
            'columns' => [
                in_array($this->input('format', 'csv'), ['pdf_zip', 'attachments_zip'], true) ? 'present' : 'required',
                'array',
                function ($attribute, $value, $fail) use ($validColumns) {
                    $submittedColumns = array_keys($value);
                    $invalidColumns = array_diff($submittedColumns, $validColumns);
                    if (!empty($invalidColumns)) {
                        $fail(trans('validation.custom.export.invalid_columns', [
                            'columns' => implode(', ', $invalidColumns),
                        ]));
                    }
                },
            ],
            'columns.*' => ['boolean', 'required'],

            // How many rows one response becomes. Absent means one per
            // response, which is what every export has always produced.
            'row_mode' => ['sometimes', Rule::in([SubmissionExportRowMode::RESPONSES, SubmissionExportRowMode::ITEMS])],

            // Which repeatable group the rows split by. Required in item mode
            // and checked against this form's own groups, so an export cannot
            // be started against a group that is not there.
            'repeater_field_id' => [
                'exclude_unless:row_mode,' . SubmissionExportRowMode::ITEMS,
                'required',
                'string',
                Rule::in($this->repeaterFieldIds()),
            ],

            'submissionIds' => 'nullable|array|max:10000',
            'submissionIds.*' => [
                'integer',
                'distinct',
                Rule::exists('form_submissions', 'id')->where('form_id', $this->form->id),
            ],
        ];
    }

    public function withValidator($validator): void
    {
        $validator->after(function ($validator) {
            if ($this->input('row_mode') !== SubmissionExportRowMode::ITEMS) {
                return;
            }

            if (!in_array($this->input('format', 'csv'), self::ITEM_ROW_FORMATS, true)) {
                $validator->errors()->add(
                    'row_mode',
                    trans('validation.custom.export.row_mode_format')
                );
            }
        });
    }

    /**
     * The groups this form can split rows by.
     *
     * Live properties only. A group the author removed still has its answers
     * exported inside whichever response holds them, but choosing a deleted
     * group as the thing that defines a row is asking for a report of a
     * question the form no longer has.
     *
     * @return list<string>
     */
    private function repeaterFieldIds(): array
    {
        return collect(RepeaterSchema::repeatersIn($this->form->properties ?? []))
            ->pluck('id')
            ->filter()
            ->map(fn ($id) => (string) $id)
            ->values()
            ->all();
    }
}
