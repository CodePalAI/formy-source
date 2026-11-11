<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use Throwable;

/**
 * Which pages of a multi-page form a respondent actually passed through.
 *
 * A page break can carry a `skip-to-page` rule, so the route through a form is
 * no longer "every page in order" — a respondent can be sent from page 1 to
 * page 4 and never see what was on 2 and 3. Pages are otherwise a purely
 * client-side idea: nothing in the submit path knows they exist, so a required
 * field on a page that was jumped over arrives missing and gets rejected, on a
 * question the respondent was never asked and cannot go back to.
 *
 * This walks the same route the browser walked, from the same answers, so the
 * submit path can tell the difference between a question left blank and a
 * question never put, and can leave out of the response an answer the
 * respondent gave on a page their final route skipped (LogicHiddenAnswers).
 *
 * Mirrors `client/lib/forms/page-reachability.js`, which follows
 * `useFormStructure` and `routePageIndexes` in the browser.
 */
class FormPageReachability
{
    public const ACTION = 'skip-to-page';

    /**
     * Ids of properties sitting on a page this submission never reached.
     *
     * @param  array  $data  the answers, computed and forced values merged in
     * @return array<int, string>
     */
    public static function unreachedPropertyIds(Form $form, array $data): array
    {
        // A focused form shows one question at a time and has no page to
        // branch past: the browser ignores a skip rule there.
        if (($form->presentation_style ?? null) === 'focused' && empty($form->document_template)) {
            return [];
        }

        $properties = is_array($form->properties) ? $form->properties : [];
        // A select answered with an option's id reads as the option's name,
        // which is what a condition compares against.
        $data = FormLogicPropertyResolver::withSelectOptionNames($properties, $data);
        $pages = self::pages($properties, $data);
        if (count($pages) < 2) {
            return [];
        }

        $reached = self::walk($pages, $data);

        $ids = [];
        foreach ($pages as $index => $page) {
            if (isset($reached[$index])) {
                continue;
            }
            foreach ($page as $property) {
                if (isset($property['id'])) {
                    $ids[] = $property['id'];
                }
            }
        }

        return $ids;
    }

    /**
     * Group properties into pages, each page closed by its own page break.
     *
     * The break belongs to the page it ends, because the break is the block
     * that owns the Next button and therefore the branch. A run with nothing
     * but page breaks in it is no page at all in the browser, so it is none
     * here either, and its break branches nowhere.
     *
     * @return array<int, array<int, array>>
     */
    private static function pages(array $properties, array $data): array
    {
        $pages = [];
        $page = [];
        $hasContent = false;
        foreach ($properties as $property) {
            if (! is_array($property)) {
                continue;
            }
            $page[] = $property;
            $isBreak = ($property['type'] ?? null) === 'nf-page-break';
            $hasContent = $hasContent || ! $isBreak;
            if ($isBreak && ! self::isHidden($property, $data)) {
                if ($hasContent) {
                    $pages[] = $page;
                }
                $page = [];
                $hasContent = false;
            }
        }
        if ($hasContent) {
            $pages[] = $page;
        }

        return $pages;
    }

    /**
     * Follow the route the answers produce, collecting every page landed on.
     *
     * Each Next goes where the page's branch sends it, or else to the next
     * page with anything on screen: the browser never lands on a page whose
     * every block is hidden, so a branch on such a page is never taken. A
     * skip may only go forward — the browser refuses a backward target
     * because a respondent cannot tell a loop from a frozen form — so the
     * walk strictly advances and always terminates.
     *
     * @return array<int, true> reached page indexes, as a set
     */
    private static function walk(array $pages, array $data): array
    {
        $reached = [0 => true];
        $current = 0;
        $total = count($pages);

        while ($current < $total) {
            $next = self::skipTargetForPage($pages, $current, $data)
                ?? self::nextRenderedPage($pages, $current + 1, $data);
            if ($next === null || $next <= $current) {
                break;
            }
            $reached[$next] = true;
            $current = $next;
        }

        return $reached;
    }

    /**
     * Where this page's Next button leads, or null to advance normally.
     */
    private static function skipTargetForPage(array $pages, int $pageIndex, array $data): ?int
    {
        $page = $pages[$pageIndex] ?? [];
        $closing = $page === [] ? null : $page[count($page) - 1];

        if (($closing['type'] ?? null) !== 'nf-page-break') {
            return null;
        }

        $logic = $closing['logic'] ?? null;
        $actions = is_array($logic) ? ($logic['actions'] ?? null) : null;
        if (! is_array($actions) || ! in_array(self::ACTION, $actions, true)) {
            return null;
        }

        $skipTo = $logic['skipTo'] ?? null;
        if (empty($skipTo)) {
            return null;
        }

        try {
            if (! FormLogicConditionChecker::conditionsMet($logic['conditions'] ?? null, $data)) {
                return null;
            }
        } catch (Throwable) {
            // The browser advances normally past a branch it cannot read.
            return null;
        }

        $target = self::pageOpenedByBreak($pages, (string) $skipTo);
        if ($target === null || $target <= $pageIndex) {
            return null;
        }

        return self::isRendered($pages[$target], $data) ? $target : self::nextRenderedPage($pages, $target, $data);
    }

    /**
     * The page a given break opens — the one that starts right after it.
     */
    private static function pageOpenedByBreak(array $pages, string $breakId): ?int
    {
        for ($i = 1; $i < count($pages); $i++) {
            $previous = $pages[$i - 1];
            $closing = $previous === [] ? null : $previous[count($previous) - 1];
            if (($closing['type'] ?? null) === 'nf-page-break' && (string) ($closing['id'] ?? '') === $breakId) {
                return $i;
            }
        }

        return null;
    }

    /** First page at or after `$from` with anything on screen, or null. */
    private static function nextRenderedPage(array $pages, int $from, array $data): ?int
    {
        for ($i = max(0, $from); $i < count($pages); $i++) {
            if (self::isRendered($pages[$i], $data)) {
                return $i;
            }
        }

        return null;
    }

    /** Does this page put anything on screen? A page break is the split, not content. */
    private static function isRendered(array $page, array $data): bool
    {
        foreach ($page as $property) {
            if (($property['type'] ?? null) !== 'nf-page-break' && ! self::isHidden($property, $data)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Hidden as the browser's field state reads it: a PDF-only block is never
     * on the web form, and a rule that cannot be read leaves the field as the
     * author set it.
     */
    private static function isHidden(array $property, array $data): bool
    {
        if (($property['pdf_display_mode'] ?? null) === 'pdf_only') {
            return true;
        }

        try {
            return FormLogicPropertyResolver::isHidden($property, $data);
        } catch (Throwable) {
            return ! empty($property['hidden']);
        }
    }
}
