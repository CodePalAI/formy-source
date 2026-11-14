<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Models\Forms\FormSuggestionDismissal;
use App\Service\Forms\PastAnswerSuggestions;
use Illuminate\Http\Request;

/**
 * Lets an author see, and refuse, the answers their form is offering on their
 * behalf.
 *
 * Suggestions are derived from submissions rather than stored on the form, so
 * they never appear in the editor's own copy of the options — which would
 * otherwise leave an author unable to see what respondents are being shown, let
 * alone take one away. This is the window onto that.
 *
 * Dismissal is the one thing here that writes: it records the answer on the
 * field so it is never offered again, from the authenticated editor rather than
 * from the public form.
 */
class PastAnswerSuggestionController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    /**
     * A numeric answer — a year, a class number — round-trips through JSON as a
     * number, so the value that comes back is not the string it was offered as.
     */
    private static function asText(mixed $value): mixed
    {
        return is_int($value) || is_float($value) ? (string) $value : $value;
    }

    public function index(Form $form)
    {
        $this->authorize('update', $form);

        return $this->success(self::state($form));
    }

    /**
     * What the editor needs to draw the panel.
     *
     * The dismissal counts come with it because a refusal is deliberately not
     * stored on the form: without them the editor cannot know one was ever made
     * and the way back disappears on the next reload, which is the one moment
     * an author is most likely to want it.
     *
     * @return array<string, mixed>
     */
    private static function state(Form $form): array
    {
        return [
            'suggestions' => PastAnswerSuggestions::for($form),
            // Which fields are collecting at all, read from the *saved* form.
            // A field absent here has not been saved with the switch on, which
            // an author needs told apart from "saved, and nobody has answered
            // that often yet" — the editor said the second in both cases.
            'participating_fields' => array_keys(PastAnswerSuggestions::participating($form)),
            'dismissed_counts' => FormSuggestionDismissal::where('form_id', $form->id)
                ->selectRaw('field_id, count(*) as total')
                ->groupBy('field_id')
                ->pluck('total', 'field_id')
                ->all(),
        ];
    }

    public function dismiss(Request $request, Form $form)
    {
        $this->authorize('update', $form);

        $request->merge(['value' => self::asText($request->input('value'))]);

        $data = $request->validate([
            'field_id' => ['required', 'string'],
            'value' => ['required', 'string', 'max:255'],
        ]);

        // A row of its own rather than a key on the form. Writing this into
        // `properties` would mean rewriting the whole array — racing the
        // editor's own autosave, which is the lost-update problem this feature
        // was designed to avoid — and would leave the refused answer readable
        // in the public payload forever, which is the opposite of removing it.
        FormSuggestionDismissal::firstOrCreate([
            'form_id' => $form->id,
            'field_id' => $data['field_id'],
            'value_hash' => FormSuggestionDismissal::hash($data['value']),
        ]);

        return $this->success(self::state($form));
    }

    public function restore(Request $request, Form $form)
    {
        $this->authorize('update', $form);

        $request->merge(['value' => self::asText($request->input('value'))]);

        $data = $request->validate([
            'field_id' => ['required', 'string'],
            // Absent means "all of them", so an author who dismissed their way
            // into a corner has one way back rather than none.
            'value' => ['nullable', 'string', 'max:255'],
        ]);

        $dismissals = FormSuggestionDismissal::where('form_id', $form->id)
            ->where('field_id', $data['field_id']);

        if (($data['value'] ?? null) !== null) {
            $dismissals->where('value_hash', FormSuggestionDismissal::hash($data['value']));
        }

        $dismissals->delete();

        return $this->success(self::state($form));
    }
}
