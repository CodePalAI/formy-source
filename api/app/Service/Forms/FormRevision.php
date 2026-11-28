<?php

namespace App\Service\Forms;

use App\Exceptions\FormRevisionException;
use App\Models\Forms\Form;
use Illuminate\Http\Request;

final class FormRevision
{
    public const MAX = 9_007_199_254_740_991;
    public const MAX_SELECTION = 10_000;

    /** Call only after object authorization; compare only after locking the form. */
    public static function fromRequest(Request $request, Form $form): int
    {
        $body = $request->input('expected_revision');
        $header = $request->header('If-Match');
        $hasBody = $request->exists('expected_revision');
        if (!$hasBody && $header === null) {
            throw new FormRevisionException('form_revision_required', 428);
        }

        $expected = $hasBody ? self::parse($body) : null;
        if ($header !== null) {
            if (!preg_match('/^"form-([1-9][0-9]*)-v([1-9][0-9]*)"$/D', $header, $match)
                || $match[1] !== (string) $form->id) {
                throw new FormRevisionException('form_revision_invalid', 422);
            }
            $fromHeader = self::parse($match[2]);
            if ($expected !== null && $expected !== $fromHeader) {
                throw new FormRevisionException('form_revision_invalid', 422);
            }
            $expected = $fromHeader;
        }

        return $expected;
    }

    public static function parse(mixed $value): int
    {
        if ((!is_int($value) && !is_string($value))
            || !preg_match('/^[1-9][0-9]*$/D', (string) $value)
            || strlen((string) $value) > 16
            || (int) $value > self::MAX) {
            throw new FormRevisionException('form_revision_invalid', 422);
        }

        return (int) $value;
    }

    public static function check(Form $locked, int $expected): void
    {
        self::parse($expected);
        if ($locked->definition_revision !== $expected) {
            throw new FormRevisionException('form_revision_conflict', 412, $locked);
        }
    }

    public static function next(mixed $current): int
    {
        $revision = self::parse($current);
        if ($revision === self::MAX) {
            throw new FormRevisionException('form_revision_exhausted', 409);
        }

        return $revision + 1;
    }

    public static function forSelection(Request $request, iterable $forms): array
    {
        $expected = self::selection($request);
        $result = [];
        foreach ($forms as $form) {
            if (!array_key_exists($form->id, $expected)) {
                throw new FormRevisionException('form_revision_required', 428);
            }
            $result[$form->id] = self::parse($expected[$form->id]);
        }

        return $result;
    }

    public static function selection(Request $request): array
    {
        if (!$request->exists('expected_revisions')) {
            throw new FormRevisionException('form_revision_required', 428);
        }
        $expected = $request->input('expected_revisions');
        if (!is_array($expected) || count($expected) > self::MAX_SELECTION) {
            throw new FormRevisionException('form_revision_invalid', 422);
        }
        $result = [];
        foreach ($expected as $id => $revision) {
            $result[self::parse($id)] = self::parse($revision);
        }

        return $result;
    }
}
