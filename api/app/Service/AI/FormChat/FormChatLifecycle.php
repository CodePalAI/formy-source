<?php

namespace App\Service\AI\FormChat;

use App\Models\Forms\Form;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use Carbon\CarbonImmutable;

/**
 * Whether the form is open, and to whom: publishing, unpublishing, closing
 * it now or on a date, and its password — requested in the chat, confirmed
 * by the owner.
 *
 * Each of these decides whether the public can reach the form at all, so none
 * is applied on the assistant's word. The reply carries a card with exactly
 * what would change; on the owner's yes the client sets those values on the
 * form the editor holds — the way the settings tabs set them — and the form's
 * own save stores them, through its own checks. Publishing goes further and
 * presses the editor's own publish button for them, with every question that
 * button asks.
 *
 * A password is taken only exactly as the owner typed it in this
 * conversation; one the model chose would lock the owner's respondents out
 * with a password nobody gave them.
 */
final class FormChatLifecycle
{
    public const ACTION = FormChatOperationSchemas::ACTION_SET_FORM_LIFECYCLE;

    /** Where the form's current state rides inside the generation params. */
    public const PARAM_CONTEXT = 'lifecycle';

    /** Owners and respondents are in Israel; dates and times are theirs. */
    public const TIMEZONE = 'Asia/Jerusalem';

    public const VISIBILITIES = ['public', 'draft', 'closed'];

    /** Longest message shown on a closed form that the chat writes. */
    public const MAX_CLOSED_TEXT = 1_000;

    /** Longest password the chat sets: the editor's field has no cap, a sentence is not a password. */
    public const MAX_PASSWORD = 100;

    public const UNVOUCHED_PASSWORD = 'lifecycle_unvouched_password';
    public const INVALID_DATE = 'lifecycle_invalid_date';
    public const PAST_DATE = 'lifecycle_date_past';
    public const UNCHANGED = 'lifecycle_unchanged';

    public const REASONS = [self::UNVOUCHED_PASSWORD, self::INVALID_DATE, self::PAST_DATE, self::UNCHANGED];

    /**
     * The form's state as saved — or a never-saved form's, which is a draft
     * with no password and no closing date.
     *
     * @return array{saved: bool, visibility: string, closes_at: ?string, has_password: bool, max_submissions_count: ?int}
     */
    public static function context(?Form $form): array
    {
        if ($form === null || $form->id === null) {
            return ['saved' => false, 'visibility' => 'draft', 'closes_at' => null, 'has_password' => false, 'max_submissions_count' => null];
        }

        return [
            'saved' => true,
            'visibility' => in_array($form->visibility, self::VISIBILITIES, true) ? $form->visibility : 'draft',
            // The stored instant, not the accessor: that one answers in the
            // timezone of whichever request is asking.
            'closes_at' => ($raw = $form->getRawOriginal('closes_at'))
                ? CarbonImmutable::parse($raw, 'UTC')->toIso8601String()
                : null,
            'has_password' => (bool) $form->has_password,
            'max_submissions_count' => $form->max_submissions_count !== null ? (int) $form->max_submissions_count : null,
        ];
    }

    public static function promptListing(array $params, ?CarbonImmutable $now = null): string
    {
        $context = self::contextFrom($params);
        $now = ($now ?? CarbonImmutable::now())->setTimezone(self::TIMEZONE);

        $closes = $context['closes_at'] !== null
            ? CarbonImmutable::parse($context['closes_at'])->setTimezone(self::TIMEZONE)->format('Y-m-d H:i') . ' Israel time'
            : 'none';

        return implode("\n", [
            'State: ' . match ($context['visibility']) {
                'public' => 'published',
                'closed' => 'closed to new responses',
                default => 'draft, not published',
            } . ($context['saved'] ? '' : ' (never saved)') . '.',
            'Closes automatically at: ' . $closes . '.',
            'Closes after this many responses (the `set_experience` setting max_submissions_count): '
                . ($context['max_submissions_count'] ?? 'no limit') . '.',
            'Password: ' . ($context['has_password'] ? 'set' : 'none') . '.',
            'Now in Israel: ' . $now->format('Y-m-d H:i, l') . '.',
        ]);
    }

    /**
     * Turn the answer's `set_form_lifecycle` into a proposal the owner
     * confirms, or the reason it cannot be one.
     *
     * @return array{proposals: list<array<string, mixed>>, outcomes: list<array<string, mixed>>}
     */
    public static function propose(mixed $formOperations, array $params, ?CarbonImmutable $now = null): array
    {
        $result = ['proposals' => [], 'outcomes' => []];
        if (! is_array($formOperations)) {
            return $result;
        }

        $first = null;
        foreach (array_values($formOperations) as $index => $operation) {
            if (! is_array($operation) || ($operation['action'] ?? null) !== self::ACTION) {
                continue;
            }
            if ($first !== null) {
                $result['outcomes'][] = self::outcome($index, 'rejected', 'conflicting_operations');

                continue;
            }
            $first = $index;

            $built = self::build($operation, $params, ($now ?? CarbonImmutable::now())->setTimezone(self::TIMEZONE));
            if (isset($built['reason'])) {
                $result['outcomes'][] = self::outcome($index, $built['status'] ?? 'rejected', $built['reason'], $built['value'] ?? null);

                continue;
            }
            $result['proposals'][] = $built['proposal'];
        }

        return $result;
    }

    /** @return array{proposal: array<string, mixed>}|array{reason: string, status?: string, value?: ?string} */
    private static function build(array $operation, array $params, CarbonImmutable $now): array
    {
        $context = self::contextFrom($params);
        $changes = [];

        $visibility = $operation['visibility'] ?? null;
        if ($visibility !== null) {
            if (! in_array($visibility, self::VISIBILITIES, true)) {
                return ['reason' => 'invalid_operation'];
            }
            if ($visibility !== $context['visibility']) {
                $changes['visibility'] = $visibility;
            }
        }

        $removeDate = ($operation['remove_closing_date'] ?? false) === true;
        $closesAt = is_string($operation['closes_at'] ?? null) ? trim($operation['closes_at']) : '';
        if ($removeDate && $closesAt !== '') {
            return ['reason' => 'invalid_operation'];
        }
        if ($closesAt !== '') {
            $date = self::parseLocal($closesAt);
            if ($date === null) {
                return ['reason' => self::INVALID_DATE, 'value' => mb_substr($closesAt, 0, 40)];
            }
            if ($date->lessThanOrEqualTo($now)) {
                return ['reason' => self::PAST_DATE, 'value' => $date->format('Y-m-d H:i')];
            }
            $current = $context['closes_at'] !== null ? CarbonImmutable::parse($context['closes_at']) : null;
            if ($current === null || ! $current->equalTo($date)) {
                $changes['closes_at'] = $date->toIso8601String();
            }
        } elseif ($removeDate && $context['closes_at'] !== null) {
            $changes['closes_at'] = null;
        }

        $closedText = self::text($operation['closed_text'] ?? null, self::MAX_CLOSED_TEXT);
        if ($closedText !== null && (isset($changes['closes_at']) || ($changes['visibility'] ?? null) === 'closed')) {
            $changes['closed_text'] = '<p>' . e($closedText) . '</p>';
        }

        $removePassword = ($operation['remove_password'] ?? false) === true;
        $password = is_string($operation['password'] ?? null) ? $operation['password'] : '';
        if ($removePassword && $password !== '') {
            return ['reason' => 'invalid_operation'];
        }
        if ($password !== '') {
            // As typed, character for character: a password the model trimmed,
            // re-cased or completed is not the one the owner will hand out.
            if (mb_strlen($password) > self::MAX_PASSWORD || ! FormChatOwnerWords::fromParams($params)->wrotePassword($password)) {
                return ['reason' => self::UNVOUCHED_PASSWORD];
            }
            $changes['password'] = $password;
        } elseif ($removePassword && $context['has_password']) {
            $changes['password'] = null;
        }

        if ($changes === []) {
            return ['reason' => self::UNCHANGED, 'status' => 'no_change'];
        }

        return ['proposal' => [
            'action' => self::ACTION,
            'changes' => $changes,
            // What the card says beside each change: what the form was.
            'before' => [
                'visibility' => $context['visibility'],
                'closes_at' => $context['closes_at'],
                'has_password' => $context['has_password'],
            ],
            'closes_at_local' => isset($changes['closes_at'])
                ? CarbonImmutable::parse($changes['closes_at'])->setTimezone(self::TIMEZONE)->format('Y-m-d H:i')
                : null,
        ]];
    }

    /**
     * A date, or a date and time, in Israel time. A date alone closes the form
     * at the end of that day.
     */
    private static function parseLocal(string $value): ?CarbonImmutable
    {
        $value = str_replace(' ', 'T', $value);
        foreach (['Y-m-d\TH:i:s' => false, 'Y-m-d\TH:i' => false, 'Y-m-d' => true] as $format => $dateOnly) {
            try {
                $date = CarbonImmutable::createFromFormat('!' . $format, $value, self::TIMEZONE);
            } catch (\Throwable) {
                continue;
            }
            // Carbon rolls 30 February over into March; a date that does not
            // read back as written is not one the owner gave.
            if ($date !== false && $date->format($format) === $value) {
                return $dateOnly ? $date->setTime(23, 59) : $date;
            }
        }

        return null;
    }

    /** @return array{saved: bool, visibility: string, closes_at: ?string, has_password: bool, max_submissions_count: ?int} */
    private static function contextFrom(array $params): array
    {
        $context = is_array($params[self::PARAM_CONTEXT] ?? null) ? $params[self::PARAM_CONTEXT] : [];

        return [
            'saved' => ($context['saved'] ?? false) === true,
            'visibility' => in_array($context['visibility'] ?? null, self::VISIBILITIES, true) ? $context['visibility'] : 'draft',
            'closes_at' => is_string($context['closes_at'] ?? null) && $context['closes_at'] !== '' ? $context['closes_at'] : null,
            'has_password' => ($context['has_password'] ?? false) === true,
            'max_submissions_count' => is_int($context['max_submissions_count'] ?? null) ? $context['max_submissions_count'] : null,
        ];
    }

    private static function text(mixed $value, int $max): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $value = trim(preg_replace('/\s+/u', ' ', strip_tags($value)) ?? '');

        return $value === '' ? null : mb_substr($value, 0, $max);
    }

    private static function outcome(int $index, string $status, ?string $reason, ?string $value = null): array
    {
        return array_filter([
            'operation_index' => $index,
            'action' => self::ACTION,
            'ref' => null,
            'status' => $status,
            'reason' => $reason,
            'id' => null,
            'name' => '',
            'changed_keys' => [],
            'value' => $value,
        ], static fn (mixed $item, string $key): bool => $key !== 'value' || $item !== null, ARRAY_FILTER_USE_BOTH);
    }
}
