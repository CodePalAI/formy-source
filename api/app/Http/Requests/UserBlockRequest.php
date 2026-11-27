<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class UserBlockRequest extends FormRequest
{
    public function rules()
    {
        return [
            'user_id' => 'required',
            'reason' => 'required|string|max:1000',
            /*
             * Which notice the *customer* receives, when it must differ from
             * what is recorded.
             *
             * The moderation queue pre-fills `reason` with the abuse detector's
             * verbatim output — internal, English, and written for an operator
             * judging a possible false positive — so blocking from there passes
             * `notice=automated` and the customer gets the standard Hebrew
             * suspension text instead. The copy stays server-side so it is the
             * customer's language, not whichever locale the admin is browsing
             * in. Omitted, the recorded reason is used, which is the right
             * default for a block an operator typed themselves.
             */
            'notice' => 'nullable|in:automated',
        ];
    }
}
