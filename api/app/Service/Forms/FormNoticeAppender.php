<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use Illuminate\Support\Str;

/**
 * Formy — add one standing notice to the top or bottom of many forms.
 *
 * The companion to {@see FormTextReplacer}. Replace rewrites a sentence that is
 * already there; this puts a sentence that is not there yet onto every form at
 * once — a new contact channel, a regulator's disclaimer, a notice that an
 * office has moved.
 *
 * The distinction matters because the two cannot substitute for each other. A
 * find & replace can only add text by anchoring it to text that already exists,
 * and across a few hundred forms written by different people over a decade
 * there is rarely a sentence all of them share. Appending needs no anchor.
 *
 * Re-running is safe. The notice carries a stable marker derived from its own
 * content, and a form that already carries that marker is left untouched, so a
 * run repeated after a partial failure tops up the forms that missed it instead
 * of giving the rest a second copy.
 */
class FormNoticeAppender
{
    public const POSITION_START = 'start';

    public const POSITION_END = 'end';

    public const POSITIONS = [
        self::POSITION_START,
        self::POSITION_END,
    ];

    /**
     * Longest notice accepted. Generous for a sentence or two of prose, and far
     * short of the point where somebody is pasting a whole document into every
     * form in the workspace.
     */
    public const MAX_CONTENT_LENGTH = 2000;

    /** Characters of the notice used to name the block in the editor. */
    private const NAME_LENGTH = 40;

    /**
     * Would this form take the notice?
     *
     * False when it already carries it, which is what makes a repeated run a
     * top-up rather than a duplicate.
     */
    public function accepts(Form $form, string $content): bool
    {
        $marker = $this->marker($content);

        foreach ($this->properties($form) as $property) {
            if (($property['formy_notice'] ?? null) === $marker) {
                return false;
            }

            // Also treated as already-present when the prose matches but the
            // marker does not: a block typed by hand in the editor, or one
            // added before this feature existed, is still the same notice to
            // the person reading the printed page.
            if (($property['type'] ?? null) === 'nf-text'
                && $this->normalise((string) ($property['content'] ?? '')) === $this->normalise($content)) {
                return false;
            }
        }

        return true;
    }

    /**
     * Add the notice to the form in memory. Returns false when the form already
     * had it and nothing was changed.
     *
     * The caller saves. Keeping persistence out means the preview and the apply
     * pass run the same code and cannot disagree about which forms would change.
     */
    public function apply(Form $form, string $content, string $position): bool
    {
        if (! $this->accepts($form, $content)) {
            return false;
        }

        $properties = $this->properties($form);
        $block = $this->block($content);

        if ($position === self::POSITION_START) {
            array_unshift($properties, $block);
        } else {
            $properties[] = $block;
        }

        $form->properties = $properties;

        return true;
    }

    /**
     * The block itself.
     *
     * `nf-text` is the form builder's own prose block, so a notice added here is
     * an ordinary part of the form afterwards: editable, movable and removable
     * in the editor like any block the user placed themselves. Nothing about it
     * is special-cased at render or print time.
     */
    public function block(string $content): array
    {
        return [
            'id' => (string) Str::uuid(),
            'name' => $this->name($content),
            'type' => 'nf-text',
            'content' => $content,
            'hidden' => false,
            'width' => 'full',
            // Stamped so a second run can recognise its own work. Kept on the
            // block rather than in a side table because the block travels:
            // duplicating a form, restoring a version or exporting and
            // reimporting it must all carry the marker with it.
            'formy_notice' => $this->marker($content),
        ];
    }

    /**
     * A short label for the editor's block list, taken from the notice itself.
     *
     * Read as text rather than markup, so a block list never shows a user the
     * opening tag of their own paragraph.
     */
    private function name(string $content): string
    {
        $text = trim(html_entity_decode(strip_tags($content), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        $text = trim((string) preg_replace('/\s+/u', ' ', $text));

        if ($text === '') {
            return 'Notice';
        }

        return Str::limit($text, self::NAME_LENGTH, '…');
    }

    /**
     * Identity of a notice, independent of how its markup happens to be spelled.
     *
     * Hashed from the visible text so the same sentence pasted twice with
     * different wrapping tags is recognised as one notice.
     */
    public function marker(string $content): string
    {
        return substr(hash('sha256', $this->normalise($content)), 0, 16);
    }

    private function normalise(string $content): string
    {
        $text = html_entity_decode(strip_tags($content), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $text = preg_replace('/\s+/u', ' ', $text ?? '');

        return trim(mb_strtolower((string) $text, 'UTF-8'));
    }

    /** @return array<int, array<string, mixed>> */
    private function properties(Form $form): array
    {
        $properties = $form->properties;

        return is_array($properties) ? array_values($properties) : [];
    }
}
