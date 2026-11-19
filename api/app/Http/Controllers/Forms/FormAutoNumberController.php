<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Service\Forms\AutoNumber\AutoNumberFormat;
use App\Service\Forms\AutoNumber\FormAutoNumbering;
use App\Service\Forms\FormRevision;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * The running-number panel in the form editor: what the next response will
 * receive, a dry run of a change, and applying it (FormAutoNumbering).
 */
class FormAutoNumberController extends Controller
{
    public function __construct(private readonly FormAutoNumbering $numbering)
    {
        $this->middleware('auth');
    }

    public function show(Form $form)
    {
        $this->authorize('view', $form);

        return $this->success($this->numbering->state($form))
            ->header('ETag', $form->definitionEtag());
    }

    public function preview(Request $request, Form $form)
    {
        $this->authorize('view', $form);
        [$next, $overrides] = $this->validated($request);

        return $this->success($this->numbering->preview($form, $next, $overrides));
    }

    public function update(Request $request, Form $form)
    {
        $this->authorize('update', $form);
        $expected = FormRevision::fromRequest($request, $form);
        [$next, $overrides] = $this->validated($request);
        if ($next === null && $overrides === []) {
            throw ValidationException::withMessages([
                'next' => trans('messages.auto_number.nothing_to_change'),
            ]);
        }

        $numbering = $this->numbering->apply($request->user(), $form, $expected, $next, $overrides);

        return $this->success([
            'message' => trans('messages.auto_number.saved'),
            'numbering' => $numbering,
            'form' => FormResource::make($form->fresh()),
        ])->header('ETag', $form->fresh()->definitionEtag());
    }

    /**
     * @return array{0:?int, 1:array<string, array{prefix:?string, min_digits:?int}>}
     */
    private function validated(Request $request): array
    {
        $validated = $request->validate([
            'next' => ['nullable', 'integer', 'min:1', 'max:' . AutoNumberFormat::NUMBER_MAX],
            'fields' => ['nullable', 'array', 'max:20'],
            'fields.*.id' => ['required', 'string', 'max:100', 'distinct'],
            'fields.*.prefix' => [
                'nullable',
                'string',
                'max:' . AutoNumberFormat::PREFIX_MAX_LENGTH,
                function (string $attribute, mixed $value, \Closure $fail) {
                    if (!AutoNumberFormat::isValidPrefix($value)) {
                        $fail(trans('messages.auto_number.invalid_prefix'));
                    }
                },
            ],
            'fields.*.min_digits' => ['nullable', 'integer', 'min:1', 'max:' . AutoNumberFormat::MIN_DIGITS_MAX],
        ]);

        $overrides = [];
        foreach ($validated['fields'] ?? [] as $field) {
            $overrides[$field['id']] = [
                'prefix' => AutoNumberFormat::normalizePrefix($field['prefix'] ?? null),
                'min_digits' => isset($field['min_digits']) ? (int) $field['min_digits'] : null,
            ];
        }

        return [isset($validated['next']) ? (int) $validated['next'] : null, $overrides];
    }
}
