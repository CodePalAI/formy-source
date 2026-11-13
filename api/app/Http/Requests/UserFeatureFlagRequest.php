<?php

namespace App\Http\Requests;

use App\Service\FeatureFlags\FeatureFlags;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UserFeatureFlagRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            // Validated against the live registry rather than a hand-kept
            // list, so a flag that is added or retired in config needs no
            // change here — and an unknown key is a 422 instead of a row
            // nothing will ever read.
            'flag' => ['required', 'string', Rule::in(FeatureFlags::knownKeys())],
            'enabled' => ['required', 'boolean'],
            // Why the grant exists. Optional, but the admin panel prompts for
            // it: six months later "who decided this" is the only question
            // anyone asks about a flag.
            'note' => ['nullable', 'string', 'max:255'],
        ];
    }
}
