<?php

namespace App\Service\AI\FormChat;

use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;

/**
 * Resolves the notification work a chat turn asked for into instructions the
 * applier can carry out, and refuses everything it cannot prove is safe.
 *
 * Nothing here touches the database. This class answers three questions the
 * applier should not have to: is the operation well formed, does the account
 * hold the features it needs, and — the one that matters — *where did that
 * email address come from*.
 *
 * ## The provenance rule
 *
 * Every fixed recipient must appear, verbatim, in something the owner
 * themselves wrote: this message or an earlier one in the same conversation.
 * The owner's own registered address is exempt, because the applier adds it
 * rather than the model.
 *
 * This is the rule that makes the whole capability safe to have. Without it an
 * assistant that has been told "the client's lawyer is at Shpak" can form
 * `ohad@shpak-law.com`, and a plausible address is indistinguishable from a
 * real one — the form would then quietly forward every submission, containing
 * whatever respondents type, to a person who never agreed to receive it. The
 * failure is silent, it repeats on every submission, and the owner finds out
 * from the other end.
 *
 * Checking the address against the owner's own words costs one string search
 * and closes it completely: a model cannot invent an address that the owner
 * already typed. It deliberately does not care *why* the owner typed it — an
 * address they pasted into an unrelated sentence still came from them, and a
 * rule that tried to judge intent would refuse the ordinary case of "תשלח את
 * זה גם ל-office@..., ותוסיף שדה טלפון" for being two requests at once.
 */
final class FormChatNotificationEditor
{
    /**
     * The owner's own words this turn, against which recipients are checked —
     * this message plus the conversation that led to it.
     */
    private readonly string $evidence;

    /**
     * Why the last recipient list was refused, when the reason was provenance
     * rather than shape. Held here rather than returned because the coercion
     * contract is shared with every other kind and says only yes or no.
     */
    private ?string $recipientRefusal = null;

    public function __construct(string $prompt = '', array $history = [])
    {
        $parts = [$prompt];

        foreach ($history as $entry) {
            // Only the owner's half. The assistant's own replies are model
            // output, so an address it invented once would vouch for itself on
            // the next turn — the rule would hold for exactly one message.
            if (is_array($entry) && ($entry['role'] ?? null) === 'user' && is_string($entry['content'] ?? null)) {
                $parts[] = $entry['content'];
            }
        }

        $this->evidence = mb_strtolower(implode("\n", $parts));
    }

    /**
     * Resolve a turn's notification operations.
     *
     * @param  mixed                $operations the answer's `notification_operations`
     * @param  array<string, string> $idByRef   ref => block id, covering blocks this turn added
     * @param  array<string, array>  $blocksById the form's blocks after this turn's edits
     * @param  array<string, mixed>  $params    generation params, carrying the plan entitlements
     * @return array{intents: array<int, array>, outcomes: array<int, array>}
     */
    public function resolve(mixed $operations, array $idByRef, array $blocksById, array $params = []): array
    {
        if (! is_array($operations) || $operations === []) {
            return ['intents' => [], 'outcomes' => []];
        }

        $capabilities = GeneratedFormCapabilities::fromParams($params);
        $intents = [];
        $outcomes = [];
        $seenRoles = [];

        foreach (array_values($operations) as $index => $operation) {
            $resolved = $this->resolveOne($operation, $index, $idByRef, $blocksById, $capabilities, $seenRoles);

            if ($resolved['outcome'] !== null) {
                $outcomes[] = $resolved['outcome'];

                continue;
            }

            $intents[] = $resolved['intent'];
        }

        return ['intents' => $intents, 'outcomes' => $outcomes];
    }

    /**
     * @param  array<string, bool> $seenRoles roles already configured this turn, by reference
     * @return array{intent: ?array, outcome: ?array}
     */
    private function resolveOne(
        mixed $operation,
        int $index,
        array $idByRef,
        array $blocksById,
        GeneratedFormCapabilities $capabilities,
        array &$seenRoles,
    ): array {
        if (! is_array($operation)) {
            return self::refuse($index, '', 'invalid_operation');
        }

        $action = is_string($operation['action'] ?? null) ? $operation['action'] : '';
        $descriptors = FormNotificationCatalog::spec()[$action] ?? null;

        if ($descriptors === null) {
            return self::refuse($index, $action, 'unknown_action');
        }

        if ($action === FormNotificationCatalog::ACTION_PAUSE || $action === FormNotificationCatalog::ACTION_RESUME) {
            return $this->resolveSwitch($operation, $index, $action, $descriptors);
        }

        $role = FormNotificationCatalog::roleFor($action);

        // Two operations for the same audience in one turn would have the
        // second silently overwrite the first, and only one of them would be
        // described in the summary the owner reads.
        if (isset($seenRoles[$role])) {
            return self::refuse($index, $action, 'duplicate_notification');
        }

        // A confirmation is addressed by interpolating the respondent's own
        // answer, which is a field mention — the one thing a plan without
        // advanced recipients cannot carry. Refused whole rather than
        // downgraded: there is no lesser confirmation to fall back to.
        if ($role === FormNotificationCatalog::ROLE_RESPONDENT
            && ! $capabilities->allowsFeature(FormNotificationCatalog::FEATURE_ADVANCED_RECIPIENTS)) {
            return self::refuse($index, $action, 'capability_unavailable', ['email_field']);
        }

        $settings = [];
        $refused = [];
        // Required keys that were present and could not be resolved. Kept apart
        // from the rest because a missing required key and an unusable one are
        // the same outcome — there is no notification to write either way —
        // while every other key can be dropped and the operation still stands.
        $unusable = [];
        foreach ($descriptors as $key => $descriptor) {
            $present = array_key_exists($key, $operation) && $operation[$key] !== null;

            if (! $present) {
                if ($descriptor['required'] ?? false) {
                    $refused['missing_setting'][] = $key;
                }

                continue;
            }

            if (isset($descriptor['feature']) && ! $capabilities->allowsFeature($descriptor['feature'])) {
                $refused['capability_unavailable'][] = $key;

                continue;
            }

            $this->recipientRefusal = null;
            $value = $this->coerce($operation[$key], $descriptor, $idByRef, $blocksById);

            if ($value === false) {
                if ($descriptor['required'] ?? false) {
                    $unusable[] = $key;

                    continue;
                }

                // An invented recipient is reported under its own reason. The
                // owner needs to hear "I need you to give me that address",
                // not "that setting was invalid" — the first is a request they
                // can act on and the second reads as a defect.
                $refused[$this->recipientRefusal ?? 'invalid_setting'][] = $key;

                continue;
            }

            $settings[$key] = $value[0];
        }

        // A refusal that leaves the notification unaddressable, or a new one
        // with no wording, cannot be partially applied the way a settings
        // group can — half an email is not an email.
        if ($unusable !== []) {
            return self::refuse($index, $action, 'invalid_setting', $unusable);
        }

        if (isset($refused['missing_setting'])) {
            return self::refuse($index, $action, 'missing_setting', $refused['missing_setting']);
        }

        // Every key the operation carried was refused. There is nothing left of
        // it to apply, and creating a default notification here would answer a
        // request the owner never successfully made.
        if ($settings === [] && $refused !== []) {
            return self::refuse($index, $action, array_key_first($refused), reset($refused));
        }

        $seenRoles[$role] = true;

        return [
            'intent' => [
                'operation_index' => $index,
                'action' => $action,
                'mode' => 'configure',
                'roles' => [$role],
                'settings' => $settings,
                // Carried through so a half-accepted operation still reports
                // the part it could not keep, next to the part it did.
                'refused' => $refused,
            ],
            'outcome' => null,
        ];
    }

    /**
     * @return array{intent: ?array, outcome: ?array}
     */
    private function resolveSwitch(array $operation, int $index, string $action, array $descriptors): array
    {
        $target = $operation['target'] ?? null;
        $value = $target === null ? false : FormChatValueCoercer::coerce($target, $descriptors['target']);

        if ($value === false) {
            return self::refuse($index, $action, $target === null ? 'missing_setting' : 'invalid_setting', ['target']);
        }

        $roles = $value[0] === FormNotificationCatalog::ROLE_ALL
            ? [FormNotificationCatalog::ROLE_OWNER, FormNotificationCatalog::ROLE_RESPONDENT]
            : [$value[0]];

        return [
            'intent' => [
                'operation_index' => $index,
                'action' => $action,
                'mode' => $action === FormNotificationCatalog::ACTION_PAUSE ? 'pause' : 'resume',
                'roles' => $roles,
                'settings' => [],
                'refused' => [],
            ],
            'outcome' => null,
        ];
    }

    /**
     * @param  array<string, string> $idByRef
     * @param  array<string, array>  $blocksById
     * @return array{0: mixed}|false
     */
    private function coerce(mixed $value, array $descriptor, array $idByRef, array $blocksById): array|false
    {
        return match ($descriptor['kind']) {
            'block_ref' => self::coerceBlockRef($value, $descriptor, $idByRef, $blocksById),
            'recipients' => $this->coerceRecipients($value, $descriptor),
            default => FormChatValueCoercer::coerce($value, $descriptor),
        };
    }

    /**
     * A ref from the block listing, resolved against the form as this turn
     * leaves it.
     *
     * Resolved late on purpose. A turn that adds an email question and asks for
     * a confirmation in the same sentence is the common case, and the ref for
     * that question only exists once the block editor has run. Checking the
     * type here rather than trusting the ref is what stops a confirmation being
     * addressed to a phone number.
     *
     * @return array{0: ?string}|false
     */
    private static function coerceBlockRef(mixed $value, array $descriptor, array $idByRef, array $blocksById): array|false
    {
        if (! is_string($value)) {
            return false;
        }

        $ref = strtolower(trim($value));

        if ($ref === FormChatValueCoercer::CLEAR_TEXT) {
            return ($descriptor['nullable'] ?? false) ? [null] : false;
        }

        $id = $idByRef[$ref] ?? null;
        $block = $id === null ? null : ($blocksById[$id] ?? null);

        if ($block === null || ($block['type'] ?? null) !== ($descriptor['block_type'] ?? null)) {
            return false;
        }

        return [$id];
    }

    /**
     * A list of fixed recipient addresses, each one proved against the owner's
     * own words.
     *
     * An unproved address refuses the recipient list and nothing else. The
     * rest of the operation still applies — a reworded subject survives a
     * refused address — and the notification keeps whoever it was already
     * addressed to, which for a new one is the owner themselves. The list is
     * refused whole rather than filtered: an owner told "sent to the three
     * people you named" when one was dropped is worse off than one told the
     * address is missing, because only the second sends them looking.
     *
     * @return array{0: array<int, string>}|false
     */
    private function coerceRecipients(mixed $value, array $descriptor): array|false
    {
        if (! is_array($value) || ! array_is_list($value)) {
            return false;
        }

        if (count($value) > ($descriptor['max'] ?? FormNotificationCatalog::MAX_RECIPIENTS)) {
            return false;
        }

        $addresses = [];

        foreach ($value as $candidate) {
            if (! is_string($candidate)) {
                return false;
            }

            $address = trim($candidate);

            if ($address === '') {
                continue;
            }

            if (filter_var($address, FILTER_VALIDATE_EMAIL) === false) {
                return false;
            }

            if (! $this->vouchedFor($address)) {
                $this->recipientRefusal = 'unvouched_recipient';

                return false;
            }

            $addresses[mb_strtolower($address)] = $address;
        }

        return [array_values($addresses)];
    }

    /** Whether the owner wrote this address themselves. */
    private function vouchedFor(string $address): bool
    {
        return $this->evidence !== '' && str_contains($this->evidence, mb_strtolower($address));
    }

    /**
     * @param  array<int, string> $keys
     * @return array{intent: null, outcome: array}
     */
    private static function refuse(int $index, string $action, string $reason, array $keys = []): array
    {
        return [
            'intent' => null,
            'outcome' => array_replace(
                self::outcome($index, $action, 'rejected', $reason),
                ['changed_keys' => $keys],
            ),
        ];
    }

    public static function outcome(int $index, string $action, string $status, ?string $reason): array
    {
        return [
            'operation_index' => $index,
            'action' => $action,
            'ref' => null,
            'status' => $status,
            'reason' => $reason,
            'id' => null,
            'name' => $action,
            'changed_keys' => [],
        ];
    }
}
