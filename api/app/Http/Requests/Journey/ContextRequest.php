<?php

namespace App\Http\Requests\Journey;

use Closure;

class ContextRequest extends JourneyRequest
{
    public function rules(): array
    {
        return [
            'referrer_host' => [
                'bail', 'sometimes', 'nullable', 'string', 'max:253',
                function (string $attribute, mixed $value, Closure $fail): void {
                    if (!filter_var($value, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)
                        || filter_var(rtrim($value, '.'), FILTER_VALIDATE_IP)) {
                        $fail('The referrer must be a hostname without a scheme, path, port or credentials.');
                    }
                },
            ],
        ];
    }
}
