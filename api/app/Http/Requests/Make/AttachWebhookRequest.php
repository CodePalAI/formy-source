<?php

namespace App\Http\Requests\Make;

use App\Models\Forms\Form;
use App\Rules\PublicWebhookUrlRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class AttachWebhookRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'form_id' => [
                'required',
                Rule::exists(Form::getModel()->getTable(), 'id'),
            ],
            'hookUrl' => [
                'required',
                'url',
                new PublicWebhookUrlRule(),
            ],
            // Where the flow that owns this hook lives, so the integration row
            // can offer "open in Make" instead of a generic marketing page.
            // Optional because Make's own app cannot fill it in: a webhook's
            // attach is guaranteed only `webhook.url` and `webhook.id`, and no
            // documented IML variable exposes the scenario, its team or the
            // zone needed to build the link. A hook can also be attached
            // before it belongs to any scenario at all.
            'scenario_url' => ['nullable', 'url'],
        ];
    }

    public function form(): Form
    {
        return Form::where('id', $this->input('form_id'))->firstOrFail();
    }
}
