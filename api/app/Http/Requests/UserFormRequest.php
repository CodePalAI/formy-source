<?php

namespace App\Http\Requests;

use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Forms\FormDefinitionValidator;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

abstract class UserFormRequest extends \Illuminate\Foundation\Http\FormRequest
{
    public ?Form $form;
    public array $planStripWarnings = [];
    public array $definitionInput = [];
    private ?FormDefinitionValidator $definitionValidator = null;

    public function __construct(Request $request)
    {
        $this->form = $request->route('form');
    }

    protected function prepareForValidation()
    {
        if (!$this->passesAuthorization()) {
            $this->failedAuthorization();
        }
        $this->definitionInput = $this->all();
        $this->merge($this->definitionValidator()->normalize($this->definitionInput));
        $this->planStripWarnings = $this->definitionValidator()->planStripWarnings;
    }

    private function definitionValidator(): FormDefinitionValidator
    {
        return $this->definitionValidator ??= new FormDefinitionValidator(
            $this->form,
            $this->form?->workspace ?? $this->route('workspace') ?? Workspace::find($this->input('workspace_id')),
        );
    }

    public function withValidator(Validator $validator): void
    {
        $this->definitionValidator()->withValidator($validator);
    }

    public function rules()
    {
        return $this->definitionValidator()->rules();
    }

    public function messages()
    {
        return $this->definitionValidator()->messages();
    }

    protected function failedValidation(Validator $validator)
    {
        if (!app()->environment('testing')) {
            $context = [
                'fields' => $validator->errors()->keys(),
                'form_id' => $this->form?->id,
                'route' => $this->route()?->getName(),
            ];

            // `slack_errors` resolves through SlackLoggerFactory, which returns a
            // NullHandler whenever `logging.slack.token` is empty — and production
            // configures no Slack token at all. This diagnostic was therefore being
            // discarded silently, which is what left a real author's 40 consecutive
            // 422s on the create-from-template path undiagnosable after the fact.
            // The default stack is `stderr` in production, so it reaches CloudWatch.
            // Only the error keys are recorded here, never submitted values.
            Log::warning('Form definition validation failed', $context);
            Log::channel('slack_errors')->warning('Form definition validation failed', $context);
        }

        throw new ValidationException($validator);
    }
}
