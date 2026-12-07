<?php

namespace App\Service\Forms;

use App\Service\AI\Prompts\Form\FormBlueprintSanitizer;
use Illuminate\Support\Str;

/**
 * Formy — turning a document the AI has already read into a real form.
 *
 * {@see \App\Service\AI\Prompts\Form\ReadFormDocumentPrompt} answers with a
 * transcription: a title, a summary, and a list of fields whose `type` is
 * already one of the form builder's own types. The single-form flow then feeds
 * that transcription back to the model as a *prompt* and pays for a second
 * generation call to turn it into blocks.
 *
 * That is the right trade for one document, where the second pass adds phrasing
 * and structure the transcription cannot. It is the wrong trade for six
 * hundred: it doubles the cost and the wall-clock time of an import, and it
 * introduces variation into forms whose whole purpose is to be reproduced
 * faithfully. An organisation migrating its archive wants the paper form back,
 * not an improved interpretation of it.
 *
 * So this converts instead of generating. Everything the transcription contains
 * maps onto a block directly; nothing is invented. The result is handed to the
 * same {@see FormBlueprintSanitizer} the generator's output goes through, so an
 * imported form is structurally indistinguishable from a generated one.
 */
class FormDocumentConverter
{
    /**
     * Types the reader may return. Kept here rather than read from the prompt
     * so that a type added to the transcription schema without a mapping here
     * degrades to `text` instead of reaching the sanitizer unrecognised.
     */
    private const KNOWN_TYPES = [
        'text', 'email', 'phone_number', 'number', 'date', 'select',
        'multi_select', 'checkbox', 'files', 'signature', 'rating',
        'scale', 'url', 'matrix', 'nf-text',
    ];

    /** Choice types whose options live under a key named after the type. */
    private const CHOICE_TYPES = ['select', 'multi_select'];

    /**
     * Below this, a choice list is shown as radio buttons or checkboxes rather
     * than a dropdown. Matches the guidance the generator is given, so imported
     * and generated forms look alike.
     */
    private const FLAT_CHOICE_LIMIT = 5;

    private const MAX_TITLE_LENGTH = 120;

    /**
     * Last resort only. In practice the uploaded file name gets there first,
     * and it is a better name than anything this could invent — it is what the
     * person who uploaded the document will recognise in a list of six hundred.
     */
    public const UNTITLED = 'טופס ללא שם';

    /**
     * @param  array  $document  A `ReadFormDocumentPrompt` result.
     * @param  string  $fallbackTitle  Used when the document did not name itself — the
     *                                 uploaded file name, in practice.
     * @return array{title:string, description:string, properties:array}
     */
    public function convert(array $document, string $fallbackTitle = ''): array
    {
        $blocks = [];
        $usedRefs = [];

        foreach ($document['fields'] ?? [] as $index => $field) {
            if (! is_array($field)) {
                continue;
            }

            $block = $this->block($field, $index, $usedRefs);

            if ($block !== null) {
                $blocks[] = $block;
            }
        }

        // A fresh sanitizer per document: it accumulates a ref -> id map as it
        // works, and an import runs it hundreds of times in one process.
        $blueprint = FormBlueprintSanitizer::make()->sanitize([
            'title' => $this->title($document, $fallbackTitle),
            'properties' => $blocks,
        ]);

        return [
            'title' => $blueprint['title'],
            'description' => $this->description($document),
            'properties' => $blueprint['properties'] ?? [],
        ];
    }

    /**
     * A form has to be called something, and an untitled archive is unusable.
     * The document's own title wins; the file name is the fallback precisely
     * because it is what the person who uploaded it will recognise.
     */
    private function title(array $document, string $fallbackTitle): string
    {
        $title = trim((string) ($document['title'] ?? ''));

        if ($title === '') {
            $title = trim(pathinfo($fallbackTitle, PATHINFO_FILENAME));
        }

        if ($title === '') {
            $title = trim((string) ($document['summary'] ?? ''));
        }

        return $title === ''
            ? self::UNTITLED
            : Str::limit($title, self::MAX_TITLE_LENGTH, '');
    }

    private function description(array $document): string
    {
        return trim((string) ($document['summary'] ?? ''));
    }

    /**
     * @param  array<string,bool>  $usedRefs  Mutated: refs must be unique within a form.
     */
    private function block(array $field, int $index, array &$usedRefs): ?array
    {
        $type = (string) ($field['type'] ?? 'text');

        if (! in_array($type, self::KNOWN_TYPES, true)) {
            $type = 'text';
        }

        $label = trim((string) ($field['label'] ?? ''));
        $help = trim((string) ($field['help'] ?? ''));

        if ($type === 'nf-text') {
            return $this->proseBlock($label, $help, $index, $usedRefs);
        }

        // A field with neither a label nor help text is not a field anybody can
        // answer — it is a line the reader saw and could not name. Dropping it
        // is better than adding an unlabelled input to six hundred forms.
        if ($label === '' && $help === '') {
            return null;
        }

        $block = [
            'ref' => $this->ref($label !== '' ? $label : $type, $index, $usedRefs),
            'type' => $type,
            'name' => $label !== '' ? $label : $help,
            'help' => $label !== '' ? $help : '',
            'hidden' => false,
            'required' => (bool) ($field['required'] ?? false),
            'placeholder' => '',
            'width' => 'full',
            'disabled' => false,
            'prefill' => null,
            'help_position' => null,
        ];

        if (in_array($type, self::CHOICE_TYPES, true)) {
            return $this->withOptions($block, $field, $type);
        }

        return $block;
    }

    /**
     * Printed prose — instructions, declarations, the small print above a
     * signature. It carries no answer, so the label and the paragraph are both
     * text, and whichever is longer is the paragraph.
     */
    private function proseBlock(string $label, string $help, int $index, array &$usedRefs): ?array
    {
        $content = $help !== '' ? $help : $label;
        $name = $label !== '' ? $label : Str::limit($help, 60, '…');

        if (trim($content) === '') {
            return null;
        }

        return [
            'ref' => $this->ref($name !== '' ? $name : 'text', $index, $usedRefs),
            'type' => 'nf-text',
            'name' => $name,
            'content' => '<p>' . e($content) . '</p>',
            'hidden' => false,
            'width' => 'full',
        ];
    }

    /**
     * A choice field with nothing to choose from is rejected by the sanitizer,
     * which would silently lose the question. Falling back to a text field
     * keeps the question on the form for a human to finish.
     */
    private function withOptions(array $block, array $field, string $type): array
    {
        $options = [];

        foreach ($field['options'] ?? [] as $option) {
            $name = trim((string) $option);

            if ($name === '' || isset($options[$name])) {
                continue;
            }

            $options[$name] = ['name' => $name, 'id' => $name];
        }

        if ($options === []) {
            $block['type'] = 'text';

            return $block;
        }

        $block[$type] = ['options' => array_values($options)];
        $block['without_dropdown'] = count($options) < self::FLAT_CHOICE_LIMIT;

        return $block;
    }

    /**
     * Refs are ASCII handles the sanitizer uses to wire logic and formulas, and
     * Hebrew labels transliterate to nothing at all — so a positional fallback
     * is the normal case here, not the exception.
     *
     * @param  array<string,bool>  $usedRefs
     */
    private function ref(string $label, int $index, array &$usedRefs): string
    {
        $ref = Str::snake((string) preg_replace('/[^A-Za-z0-9_ ]/', ' ', $label));
        $ref = trim((string) preg_replace('/_+/', '_', $ref), '_');

        if ($ref === '' || isset($usedRefs[$ref])) {
            $ref = 'field_' . ($index + 1);
        }

        while (isset($usedRefs[$ref])) {
            $ref .= '_x';
        }

        $usedRefs[$ref] = true;

        return $ref;
    }
}
