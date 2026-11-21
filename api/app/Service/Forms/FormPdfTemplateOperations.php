<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\PdfTemplate;
use App\Models\User;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

final class FormPdfTemplateOperations
{
    public function __construct(private readonly FormDefinitionOperations $definitions)
    {
    }

    public function read(User $actor, Form $form): array
    {
        return $this->definitions->read($actor, $form, function (Form $locked) {
            PlanPolicy::assertCanViewAnalytics($locked->workspace);

            return [
                'templates' => $locked->pdfTemplates()->get()->toArray(),
                'definition_revision' => $locked->definition_revision,
                'etag' => $locked->definitionEtag(),
            ];
        }, 'update');
    }

    public function save(User $actor, Form $form, int $expectedRevision, array $input, ?int $templateId = null): array
    {
        return $this->definitions->locked($actor, $form, $expectedRevision, function (Form $locked) use ($input, $templateId) {
            PlanPolicy::assertCanViewAnalytics($locked->workspace);
            $data = $this->validate($locked, $input);
            $template = $templateId === null
                ? new PdfTemplate(['form_id' => $locked->id, 'page_size' => 'A4'])
                : $locked->pdfTemplates()->lockForUpdate()->findOrFail($templateId);
            $before = $template->only(array_keys($data));
            $template->fill($data);
            $changed = !$template->exists || Form::canonicalDefinitionValue($before)
                !== Form::canonicalDefinitionValue($template->only(array_keys($data)));
            if ($changed) {
                $template->save();
                $locked->markRelatedDefinitionChanged();
                $locked->save();
            } else {
                $template->setRawAttributes($template->getRawOriginal(), true);
            }

            return [
                ...$template->toArray(),
                'status' => $changed ? 'updated' : 'no_op',
                'definition_revision' => $locked->definition_revision,
                'etag' => $locked->definitionEtag(),
            ];
        });
    }

    public function delete(User $actor, Form $form, int $expectedRevision, int $templateId): array
    {
        return $this->definitions->locked($actor, $form, $expectedRevision, function (Form $locked) use ($templateId) {
            PlanPolicy::assertCanViewAnalytics($locked->workspace);
            $locked->pdfTemplates()->lockForUpdate()->findOrFail($templateId)->delete();
            $locked->markRelatedDefinitionChanged();
            $locked->save();

            return [
                'message' => trans('messages.form.deleted'),
                'definition_revision' => $locked->definition_revision,
                'etag' => $locked->definitionEtag(),
            ];
        });
    }

    private function validate(Form $form, array $input): array
    {
        $validated = Validator::make($input, [
            'name' => 'required|string|max:255',
            'page_size' => 'sometimes|in:A4,Letter',
            'zones' => 'array',
            'zones.*.field_id' => 'required|string',
            'zones.*.page' => 'required|integer|min:1',
            'zones.*.x' => 'required|numeric|min:0',
            'zones.*.y' => 'required|numeric|min:0',
            'zones.*.width' => 'sometimes|numeric|min:1',
            'zones.*.font_size' => 'sometimes|numeric|min:6|max:72',
        ])->validate();
        $known = collect($form->properties ?? [])->pluck('id')->flip();
        $errors = [];
        foreach ($validated['zones'] ?? [] as $index => $zone) {
            if (!$known->has($zone['field_id'])) {
                $errors["zones.$index.field_id"] = [trans('validation.pdf_template.unknown_field')];
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $validated;
    }
}
