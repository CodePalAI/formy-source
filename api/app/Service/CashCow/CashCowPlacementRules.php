<?php

namespace App\Service\CashCow;

use App\Models\CashCow\CashCowPlacement;
use Illuminate\Validation\ValidationException;

/**
 * Turns what the settings page sends for a placement into the one canonical
 * shape the storefront loader reads, and refuses what cannot work.
 *
 * Everything here ends up in a public JSON document served to every visitor
 * of the store, so it is rebuilt field by field from known keys — nothing the
 * browser sends is passed through as-is.
 */
final class CashCowPlacementRules
{
    public const MAX_LABEL = 30;

    /**
     * @param  array<string,mixed>  $input
     * @return array{mode:string,pages:array,appearance:array,trigger:?array,frequency:?array,prefill:?array}
     *
     * @throws ValidationException
     */
    public static function normalize(array $input): array
    {
        $mode = $input['mode'] ?? null;

        if (! in_array($mode, CashCowPlacement::MODES, true)) {
            throw ValidationException::withMessages(['mode' => trans('messages.cashcow.placements.mode_required')]);
        }

        $pages = self::pages((array) ($input['pages'] ?? []), $mode);

        return [
            'mode' => $mode,
            'pages' => $pages,
            'appearance' => self::appearance((array) ($input['appearance'] ?? [])),
            'trigger' => $mode === CashCowPlacement::MODE_POPUP ? self::trigger((array) ($input['trigger'] ?? [])) : null,
            'frequency' => $mode === CashCowPlacement::MODE_POPUP ? self::frequency((array) ($input['frequency'] ?? [])) : null,
            'prefill' => $pages['thank_you'] ? self::prefill((array) ($input['prefill'] ?? [])) : null,
        ];
    }

    /** @return array{scope:string,home:bool,products:array,categories:array,content:array,thank_you:bool} */
    private static function pages(array $pages, string $mode): array
    {
        $scope = ($pages['scope'] ?? 'all') === 'some' ? 'some' : 'all';

        // A form inside the page needs a place on the page to sit; "everywhere"
        // has no such place, so inline placements always name their pages.
        if ($mode === CashCowPlacement::MODE_INLINE) {
            $scope = 'some';
        }

        $productIds = self::ids($pages['products']['ids'] ?? []);
        $paths = self::paths($pages['content']['paths'] ?? []);

        $normalized = [
            'scope' => $scope,
            'home' => $scope === 'some' && $mode !== CashCowPlacement::MODE_INLINE && (bool) ($pages['home'] ?? false),
            'products' => [
                'enabled' => $scope === 'some' && (bool) ($pages['products']['enabled'] ?? false),
                'ids' => $productIds,
            ],
            'categories' => [
                'enabled' => $scope === 'some' && $mode !== CashCowPlacement::MODE_INLINE && (bool) ($pages['categories']['enabled'] ?? false),
            ],
            'content' => [
                'enabled' => $scope === 'some' && (bool) ($pages['content']['enabled'] ?? false),
                'paths' => $paths,
            ],
            'thank_you' => (bool) ($pages['thank_you'] ?? false),
        ];

        if ($scope === 'some'
            && ! $normalized['home']
            && ! $normalized['products']['enabled']
            && ! $normalized['categories']['enabled']
            && ! $normalized['content']['enabled']
            && ! $normalized['thank_you']) {
            throw ValidationException::withMessages(['pages' => trans($mode === CashCowPlacement::MODE_INLINE
                ? 'messages.cashcow.placements.inline_pages_required'
                : 'messages.cashcow.placements.pages_required')]);
        }

        return $normalized;
    }

    /** @return array{label:string,color:string,side:string} */
    private static function appearance(array $appearance): array
    {
        $label = trim(preg_replace('/\s+/u', ' ', strip_tags((string) ($appearance['label'] ?? ''))) ?? '');
        $color = (string) ($appearance['color'] ?? 'store');

        return [
            'label' => $label === '' ? trans('messages.cashcow.placements.default_label') : mb_substr($label, 0, self::MAX_LABEL),
            'color' => preg_match('/^#[0-9a-f]{6}$/i', $color) === 1 ? strtolower($color) : 'store',
            'side' => ($appearance['side'] ?? 'end') === 'start' ? 'start' : 'end',
        ];
    }

    /** @return array{kind:string,seconds:int,percent:int} */
    private static function trigger(array $trigger): array
    {
        $kind = in_array($trigger['kind'] ?? null, ['delay', 'scroll', 'exit'], true) ? $trigger['kind'] : 'delay';

        return [
            'kind' => $kind,
            'seconds' => max(0, min(120, (int) ($trigger['seconds'] ?? 8))),
            'percent' => max(10, min(100, (int) ($trigger['percent'] ?? 50))),
        ];
    }

    /** @return array{kind:string,days:int} */
    private static function frequency(array $frequency): array
    {
        return [
            'kind' => ($frequency['kind'] ?? 'days') === 'session' ? 'session' : 'days',
            'days' => max(1, min(90, (int) ($frequency['days'] ?? 7))),
        ];
    }

    /** @return array<string,string> */
    private static function prefill(array $prefill): array
    {
        $normalized = [];

        foreach (['order_id', 'total', 'products'] as $key) {
            $fieldId = $prefill[$key] ?? null;

            if (is_string($fieldId) && preg_match('/^[A-Za-z0-9_-]{1,64}$/', $fieldId) === 1) {
                $normalized[$key] = $fieldId;
            }
        }

        return $normalized;
    }

    /** @return list<string> */
    private static function ids(mixed $ids): array
    {
        $clean = [];

        foreach ((array) $ids as $id) {
            if ((is_int($id) || is_string($id)) && preg_match('/^\d{1,12}$/', (string) $id) === 1) {
                $clean[] = (string) $id;
            }
        }

        return array_values(array_unique(array_slice($clean, 0, 200)));
    }

    /** @return list<string> */
    private static function paths(mixed $paths): array
    {
        $clean = [];

        foreach ((array) $paths as $path) {
            if (! is_string($path)) {
                continue;
            }

            $path = trim($path);
            $parsed = parse_url($path, PHP_URL_PATH);
            $path = is_string($parsed) ? $parsed : $path;
            $path = '/'.ltrim(rawurldecode($path), '/');

            if ($path !== '/' && mb_strlen($path) <= 200 && preg_match('/[<>"\'\s]/u', $path) !== 1) {
                $clean[] = rtrim($path, '/');
            }
        }

        return array_values(array_unique(array_slice($clean, 0, 50)));
    }
}
