<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\ResolvesAiWorkspace;
use App\Http\Requests\Concerns\ValidatesAiAttachments;
use App\Http\Requests\Concerns\ValidatesAiCompletionIds;
use App\Rules\MaxJsonBytes;
use App\Service\AI\AiRequestLimits;
use App\Service\AI\FormChat\FormSettingsCatalog;
use App\Service\Plans\PlanPolicy;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Formy: one turn of the "chat with your form" conversation.
 *
 * The form structure arrives from the editor rather than being loaded from the
 * database, for the same reason the formula generator does it: authors talk to
 * the assistant about the form in front of them, which routinely contains
 * unsaved edits. A turn that reasoned about the *saved* form would answer
 * questions about a form the author cannot see.
 *
 * That makes the structure untrusted input. It is bounded here — shape, block
 * count, prompt and history length — and `FormChatEditPrompt` renders only the
 * keys its own response schema can express, so nothing else reaches the model.
 */
class AiChatFormRequest extends FormRequest
{
    use ResolvesAiWorkspace;
    use ValidatesAiAttachments;
    use ValidatesAiCompletionIds;

    /**
     * A form larger than this is past the point where a single chat turn can
     * reason about it usefully, and well past the point where it is worth
     * spending the context window on.
     */
    public const MAX_BLOCKS = AiRequestLimits::MAX_FORM_BLOCKS;

    /**
     * Turns of prior conversation the editor may replay. Ten covers the
     * back-and-forth of a real editing session while keeping the prompt bounded
     * regardless of how long a session runs.
     */
    public const MAX_HISTORY_TURNS = 10;

    public function rules(): array
    {
        return [
            // Required only when nothing is attached, matching generation: an
            // author who drops a second page into the chat has said enough.
            'chat_prompt' => 'required_without:attachment_ids|nullable|string|max:' . AiRequestLimits::MAX_PROMPT_CHARS,
            'form_id' => 'nullable|integer|exists:forms,id',
            'workspace_id' => 'nullable|integer|exists:workspaces,id',
            'current_form_structure' => ['required', 'array', new MaxJsonBytes(AiRequestLimits::MAX_FORM_STRUCTURE_BYTES)],
            'current_form_structure.title' => 'nullable|string|max:255',
            'current_form_structure.properties' => 'present|array|max:' . self::MAX_BLOCKS,
            'current_form_structure.properties.*' => 'array',
            'current_form_structure.properties.*.id' => 'required|string|max:255|distinct:strict',
            'current_form_structure.properties.*.type' => 'required|string|max:64',

            // The form-level settings the assistant may change, sent so a turn
            // can tell an actual change from a request for what the form
            // already has. Bounded to the catalog's own keys: anything else in
            // here would be untrusted input rendered into the prompt for no
            // purpose the response schema could act on.
            'current_form_structure.settings' => ['nullable', 'array:' . implode(',', self::settingsKeys())],
            'current_form_structure.settings.seo_meta' => 'nullable|array',
            'current_form_structure.settings.pdf_settings' => 'nullable|array',

            'focus_field_ids' => 'nullable|array|max:' . self::MAX_BLOCKS,
            'focus_field_ids.*' => 'string|max:255',

            'history' => 'nullable|array|max:' . self::MAX_HISTORY_TURNS,
            'history.*.role' => 'required|string|in:user,assistant',
            'history.*.content' => 'required|string|max:2000',

            'generation_params' => 'nullable|array:presentation_style',
            'generation_params.presentation_style' => 'nullable|in:classic,focused',

            // Present when this turn is the author acting on a scan they just
            // uploaded. That read was charged; this turn rides on it.
            'source_completion_id' => $this->sourceCompletionRules(),
        ] + $this->attachmentRules();
    }

    /**
     * The settings keys the editor may send, derived from the catalog so a
     * setting added there is accepted here without a second edit.
     *
     * @return array<int, string>
     */
    private static function settingsKeys(): array
    {
        $keys = [];

        foreach (FormSettingsCatalog::spec() as $descriptors) {
            foreach ($descriptors as $key => $descriptor) {
                [$container, $target] = FormSettingsCatalog::target($key, $descriptor);
                $keys[] = $container ?? $target;
            }
        }

        return array_values(array_unique($keys));
    }

    /**
     * Same three-stage gate as every other AI entry point, in the same order:
     * the paid capability first so a Free user is sent to the `ai_generation`
     * upgrade rather than a length error, then the tier's prompt cap, and the
     * monthly allowance last — charged only once the turn is known to be
     * well-formed, so a rejected message never costs the author a generation.
     */
    protected function passedValidation(): void
    {
        PlanPolicy::assertCanUseAiGeneration($this->user(), $this->aiWorkspace());

        if ($this->user()) {
            PlanPolicy::assertAiPromptLength($this->user(), (string) $this->input('chat_prompt', ''), $this->aiWorkspace());
        }

        $this->assertAttachmentsWithinPlan();

        // Charging is coupled to completion persistence in
        // AiCompletionAcceptance, after this request is fully valid.
    }
}
