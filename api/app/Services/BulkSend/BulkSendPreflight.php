<?php

namespace App\Services\BulkSend;

use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\Contact;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Service\Forms\FormPrefillSanitizer;
use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\PhoneNumber;
use App\Services\Signing\SignerNameMatcher;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Collection;

/**
 * The row check: what each document of a batch would be, and what is wrong
 * with it, before anything is sent.
 *
 * Every row, contact or group of rows becomes one document. Each document is
 * built exactly as the send builds it ({@see BulkSendDocumentBuilder}) and its
 * signing chain resolved by the same planner the round starts from
 * ({@see SigningFlowService::planSteps()}), so a document the check passes is
 * one that sends, and one it rejects would have been refused anyway.
 *
 * Pure: no writes, and no query per row — the form's steps, fields and plan
 * limit are read once. Five thousand rows are checked in well under a second.
 *
 * Severity:
 * - error: the document will not be sent (it is kept in the batch history as
 *   "not sent", with the reason, unless the row could not be stored at all);
 * - warning: it is sent, but something differs from what the sheet asked for;
 * - info: worth knowing, nothing is wrong.
 */
final class BulkSendPreflight
{
    /** Documents returned to the client; the rest are counted, not listed. */
    public const DOCUMENT_LIMIT = 200;

    /** Issues returned to the client; the rest are counted, not listed. */
    public const ISSUE_LIMIT = 500;

    public const SEVERITY_ERROR = 'error';
    public const SEVERITY_WARNING = 'warning';
    public const SEVERITY_INFO = 'info';

    public const STATUS_READY = 'ready';
    public const STATUS_WARNING = 'warning';
    public const STATUS_ERROR = 'error';

    public const INVALID_EMAIL = 'invalid_email';
    public const DUPLICATE_EMAIL = 'duplicate_email';
    public const SIGNER_EMAIL_MISSING = 'signer_email_missing';
    public const TOO_MANY_SIGNERS = 'too_many_signers';
    public const MISSING_GROUP_VALUE = 'missing_group_value';
    public const ROUTES_NOWHERE = 'routes_nowhere';

    public const PHONE_UNPARSEABLE = 'phone_unparseable';
    public const PHONE_MISSING_FOR_SMS = 'phone_missing_for_sms';
    public const SHARED_EMAIL = 'shared_email';
    public const DUPLICATE_SIGNER = 'duplicate_signer';
    public const GROUP_VALUES_CONFLICT = 'group_values_conflict';

    public const OPTIONAL_SIGNER_SKIPPED = 'optional_signer_skipped';
    public const OTP_SMS_FOR_SHARED_EMAIL = 'otp_sms_for_shared_email';
    public const SAME_ADDRESS_ALL_STEPS = 'same_address_all_steps';

    public const SEVERITIES = [
        self::INVALID_EMAIL => self::SEVERITY_ERROR,
        self::DUPLICATE_EMAIL => self::SEVERITY_ERROR,
        self::SIGNER_EMAIL_MISSING => self::SEVERITY_ERROR,
        self::TOO_MANY_SIGNERS => self::SEVERITY_ERROR,
        self::MISSING_GROUP_VALUE => self::SEVERITY_ERROR,
        self::ROUTES_NOWHERE => self::SEVERITY_ERROR,
        self::PHONE_UNPARSEABLE => self::SEVERITY_WARNING,
        self::PHONE_MISSING_FOR_SMS => self::SEVERITY_WARNING,
        self::SHARED_EMAIL => self::SEVERITY_WARNING,
        self::DUPLICATE_SIGNER => self::SEVERITY_WARNING,
        self::GROUP_VALUES_CONFLICT => self::SEVERITY_WARNING,
        self::OPTIONAL_SIGNER_SKIPPED => self::SEVERITY_INFO,
        self::OTP_SMS_FOR_SHARED_EMAIL => self::SEVERITY_INFO,
        self::SAME_ADDRESS_ALL_STEPS => self::SEVERITY_INFO,
    ];

    private readonly string $mode;

    private readonly bool $grouped;

    private readonly ?string $groupLabel;

    /** Whether documents of this batch start a signing round at all. */
    private readonly bool $routes;

    /** A fill batch texted rather than mailed: the email column is only a name tag. */
    private readonly bool $fillSms;

    private readonly ?BulkSendDocumentBuilder $builder;

    /** @var Collection<int,FormSigningStep> */
    private readonly Collection $routed;

    /** @var array<string,array<string,mixed>> */
    private readonly array $known;

    /** @var array<int,int> step id => its 1-based place in the round, as the builder numbers it */
    private array $positions = [];

    /** @var array<int,int> step id => the signer (0-based) a grouped document addresses it to */
    private array $stepSigner = [];

    private bool $planMaxRead = false;

    private ?int $planMax = null;

    /** @var list<array<string,mixed>> */
    private array $documents = [];

    /** @var list<array{row:int,email:string,first_row:int}> */
    private array $duplicates = [];

    private int $duplicateCount = 0;

    private int $invalidCount = 0;

    // The part of those two the row check does not show as documents: the
    // same person chosen twice from the address book (or listed in the sheet
    // as well), and contacts whose saved address is unusable.
    private int $mergedCount = 0;

    private int $invalidContactCount = 0;

    /** @var list<array<string,mixed>> */
    private array $batchIssues = [];

    /** @var array<string,?string> raw phone => E.164, or null when it does not parse */
    private array $phoneCache = [];

    private function __construct(
        private readonly Form $form,
        string $mode,
        array $grouping,
        ?string $deliveryChannel,
    ) {
        $this->mode = in_array($mode, BulkSend::MODES, true) ? $mode : BulkSend::MODE_SIGN;
        $sign = $this->mode === BulkSend::MODE_SIGN;

        $this->known = FormPrefillSanitizer::fieldsById($form);
        $this->builder = $sign ? BulkSendDocumentBuilder::for($form) : null;
        $this->routed = $this->builder?->routedSteps() ?? collect();
        $this->routes = $sign && (bool) $form->signing_flow_enabled && $this->routed->isNotEmpty();

        $label = trim((string) ($grouping['column_label'] ?? ''));
        $this->grouped = $sign && filter_var($grouping['enabled'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $this->groupLabel = $this->grouped && $label !== '' ? mb_substr($label, 0, 100) : null;
        $this->fillSms = $this->mode === BulkSend::MODE_FILL && $deliveryChannel === BulkSend::DELIVERY_SMS;

        foreach ($this->routed->values() as $index => $step) {
            $this->positions[(int) $step->id] = $index + 1;
        }
        foreach ($this->builder?->slots() ?? [] as $slot) {
            foreach ($slot['steps'] as $step) {
                $this->stepSigner[(int) $step->id] = $slot['index'];
            }
        }
    }

    /**
     * Check a batch.
     *
     * Contacts come first and are deduplicated quietly, as they always were: a
     * contact who is also on the sheet is one document, carrying the sheet's
     * values when the contact has none. Sheet rows are reported row by row.
     *
     * @param iterable<Contact|array{email?:mixed,name?:mixed,phone?:mixed,prefill?:mixed,group?:mixed,row?:mixed}> $items
     * @param array{enabled?:mixed,column_label?:mixed} $grouping
     */
    public static function run(
        Form $form,
        iterable $items,
        string $mode = BulkSend::MODE_SIGN,
        array $grouping = [],
        ?string $deliveryChannel = null,
    ): self {
        $preflight = new self($form, $mode, $grouping, $deliveryChannel);
        $preflight->collect($items);
        foreach (array_keys($preflight->documents) as $index) {
            $preflight->check($preflight->documents[$index]);
        }
        $preflight->checkBatch();

        return $preflight;
    }

    /**
     * Every document, in batch order.
     *
     * Each carries `stored` (whether it can be kept in the history at all),
     * `error` (null, or `{code, params, row_caused}`) and what the send needs:
     * `email`, `name`, `phone`, `prefill`, `group`, `group_key`, `signers` and
     * `rows`.
     *
     * @return list<array<string,mixed>>
     */
    public function documents(): array
    {
        return $this->documents;
    }

    /**
     * Whether a document is dispatched.
     *
     * A document the sheet got wrong is not. One the *form* gets wrong — a
     * fixed step with no usable address, say — is, and fails there, the way it
     * always has: the sheet cannot fix it, so it is reported, not filtered out.
     */
    public static function dispatches(array $document): bool
    {
        return ($document['stored'] ?? true) !== false
            && (($document['error'] ?? null) === null || ! ($document['error']['row_caused'] ?? true));
    }

    /** Documents this batch dispatches, and charges for. */
    public function dispatchCount(): int
    {
        return count(array_filter($this->documents, fn (array $document) => self::dispatches($document)));
    }

    /**
     * Whether the form's own round stops a document, which no row can fix.
     *
     * Such a document is still dispatched, and fails there; this lets the
     * estimate refuse the batch before anything is attempted.
     */
    public function hasFormProblem(): bool
    {
        foreach ($this->documents as $document) {
            if (($document['error'] ?? null) !== null && ! ($document['error']['row_caused'] ?? true)) {
                return true;
            }
        }

        return false;
    }

    /** Documents with nothing wrong at all. */
    public function sendableCount(): int
    {
        return count(array_filter($this->documents, fn (array $document) => $document['error'] === null));
    }

    /**
     * Sheet rows that repeat an earlier row's address, first ones only: the
     * response never echoes a whole sheet back.
     *
     * @return list<array{row:int,email:string,first_row:int}>
     */
    public function duplicates(): array
    {
        return array_slice($this->duplicates, 0, self::ISSUE_LIMIT);
    }

    public function duplicateCount(): int
    {
        return $this->duplicateCount;
    }

    public function invalidCount(): int
    {
        return $this->invalidCount;
    }

    public function groupingEnabled(): bool
    {
        return $this->grouped;
    }

    public function groupLabel(): ?string
    {
        return $this->groupLabel;
    }

    /** @return array{documents:int,sendable:int,signers:int,ready:int,warning:int,error:int,skipped_signers:int} */
    public function summary(): array
    {
        $summary = [
            'documents' => count($this->documents),
            'sendable' => 0,
            'signers' => 0,
            'ready' => 0,
            'warning' => 0,
            'error' => 0,
            'skipped_signers' => 0,
        ];
        foreach ($this->documents as $document) {
            $summary[$document['status']]++;
            $summary['signers'] += max(1, count($document['signers']));
            $summary['skipped_signers'] += $document['skipped_signers'];
            if ($document['error'] === null) {
                $summary['sendable']++;
            }
        }

        return $summary;
    }

    /**
     * What the review step shows: the counts, the first documents, the first
     * issues, and which sheet rows need fixing.
     *
     * Capped: a batch is never echoed back whole. `row_problems` names rows
     * and issue codes only, so the client can mark its own copy of the sheet.
     *
     * @return array<string,mixed>
     */
    public function response(): array
    {
        $documents = [];
        foreach (array_slice($this->documents, 0, self::DOCUMENT_LIMIT) as $document) {
            $documents[] = $this->presentDocument($document);
        }

        $issues = [];
        $issueCount = 0;
        $rowProblems = [];
        foreach ($this->allIssues() as [$issue, $document]) {
            $issueCount++;
            if (count($issues) < self::ISSUE_LIMIT) {
                $issues[] = $this->presentIssue($issue, $document);
            }
            if ($issue['severity'] === self::SEVERITY_INFO) {
                continue;
            }
            $rows = $issue['rows'] !== [] ? $issue['rows'] : ($document['rows'] ?? []);
            foreach ($rows as $row) {
                $rowProblems[$row] ??= ['row' => $row, 'severity' => self::SEVERITY_WARNING, 'issues' => []];
                if ($issue['severity'] === self::SEVERITY_ERROR) {
                    $rowProblems[$row]['severity'] = self::SEVERITY_ERROR;
                }
                $rowProblems[$row]['issues'][] = ['code' => $issue['code'], 'params' => $issue['params']];
            }
        }
        ksort($rowProblems);

        return [
            'grouping' => [
                'enabled' => $this->grouped,
                'column_label' => $this->groupLabel,
            ],
            'summary' => $this->summary(),
            'documents' => $documents,
            'documents_truncated' => count($this->documents) > self::DOCUMENT_LIMIT,
            'issues' => $issues,
            'issue_count' => $issueCount,
            'issues_truncated' => $issueCount > self::ISSUE_LIMIT,
            'row_problems' => array_values($rowProblems),
            'duplicates' => $this->duplicates(),
            'duplicates_truncated' => count($this->duplicates) > self::ISSUE_LIMIT,
            'merged_count' => $this->mergedCount,
            'invalid_contact_count' => $this->invalidContactCount,
        ];
    }

    /** @param iterable<Contact|array<string,mixed>> $items */
    private function collect(iterable $items): void
    {
        $contacts = [];
        $rows = [];
        foreach ($items as $item) {
            if ($item instanceof Contact) {
                $contacts[] = $item;
            } elseif (is_array($item)) {
                $rows[] = $item;
            }
        }

        /** @var array<string,array{document:int,row:?int}> $byEmail */
        $byEmail = [];
        foreach ($contacts as $contact) {
            $email = $this->normalizeEmail($contact->email);
            if (! $this->isEmail($email)) {
                $this->invalidCount++;
                $this->invalidContactCount++;

                continue;
            }
            if (isset($byEmail[$email])) {
                $this->duplicateCount++;
                $this->mergedCount++;

                continue;
            }
            [$phone, $rawPhone] = $this->phone($contact->phone);
            $name = $this->cleanName($contact->name);
            $byEmail[$email] = ['document' => count($this->documents), 'row' => null];
            $this->documents[] = $this->newDocument('contact', [
                'contact_id' => $contact->id,
                'title' => $name ?? $email,
                'email' => $email,
                'name' => $name,
                'phone' => $phone,
                'raw_phone_present' => $rawPhone,
                'prefill' => FormPrefillSanitizer::cleanWith($this->known, (array) ($contact->bulkSendPrefill ?? [])),
            ]);
        }

        /** @var array<string,int> $groups normalized group value => document index */
        $groups = [];
        foreach ($rows as $position => $item) {
            $row = $this->rowNumber($item['row'] ?? null, $position + 1);
            $email = $this->normalizeEmail($item['email'] ?? null);
            [$phone, $rawPhone] = $this->phone($item['phone'] ?? null);
            $name = $this->cleanName($item['name'] ?? null);
            $prefill = is_array($item['prefill'] ?? null) ? $item['prefill'] : [];

            if ($this->grouped) {
                $display = is_scalar($item['group'] ?? null) ? trim((string) $item['group']) : '';
                $key = BulkSendRecipient::normalizeGroupKey($display);
                if ($key === '') {
                    $document = $this->newDocument('row', [
                        'title' => $name ?? ($email !== '' ? $email : null),
                        'email' => $email !== '' ? $email : null,
                        'name' => $name,
                        'phone' => $phone,
                        'rows' => [$row],
                        'prefill' => FormPrefillSanitizer::cleanWith($this->known, $prefill),
                    ]);
                    $this->fail($document, self::MISSING_GROUP_VALUE, [], [$row]);
                    $this->documents[] = $document;

                    continue;
                }
                if (! isset($groups[$key])) {
                    $groups[$key] = count($this->documents);
                    $display = mb_substr(preg_replace('/[\s\p{Z}]+/u', ' ', $display) ?? $display, 0, 191);
                    $this->documents[] = $this->newDocument('group', [
                        'title' => $display,
                        'group' => $display,
                        'group_key' => $key,
                        'raw_prefills' => [],
                    ]);
                }
                $index = $groups[$key];
                $this->documents[$index]['signers'][] = [
                    'email' => $email !== '' ? $email : null,
                    'name' => $name,
                    'phone' => $phone,
                    'raw_phone_present' => $rawPhone,
                    'row' => $row,
                ];
                $this->documents[$index]['rows'][] = $row;
                $this->documents[$index]['raw_prefills'][] = [$row, $prefill];

                continue;
            }

            $usable = $this->isEmail($email) || ($this->fillSms && $email !== '');
            if (! $usable) {
                $this->invalidCount++;
                $document = $this->newDocument('row', [
                    'title' => $name ?? ($email !== '' ? $email : null),
                    'email' => $email !== '' ? $email : null,
                    'name' => $name,
                    'phone' => $phone,
                    'raw_phone_present' => $rawPhone,
                    'rows' => [$row],
                    'prefill' => FormPrefillSanitizer::cleanWith($this->known, $prefill),
                ]);
                $this->fail($document, self::INVALID_EMAIL, [], [$row]);
                $this->documents[] = $document;

                continue;
            }

            if (isset($byEmail[$email])) {
                $this->duplicateCount++;
                $first = $byEmail[$email];
                if ($first['row'] === null) {
                    // The same person as a contact already in the batch: one
                    // document, carrying the sheet's values if the contact had none.
                    $this->mergedCount++;
                    $kept = &$this->documents[$first['document']];
                    if ($kept['prefill'] === []) {
                        $kept['prefill'] = FormPrefillSanitizer::cleanWith($this->known, $prefill);
                    }
                    unset($kept);

                    continue;
                }

                $this->duplicates[] = ['row' => $row, 'email' => $email, 'first_row' => $first['row']];
                $document = $this->newDocument('row', [
                    'title' => $name ?? $email,
                    'email' => $email,
                    'name' => $name,
                    'phone' => $phone,
                    'rows' => [$row],
                    'stored' => false,
                ]);
                $this->fail($document, self::DUPLICATE_EMAIL, ['row' => $first['row']], [$row]);
                $this->documents[] = $document;

                continue;
            }

            $byEmail[$email] = ['document' => count($this->documents), 'row' => $row];
            $this->documents[] = $this->newDocument('row', [
                'title' => $name ?? $email,
                'email' => $email,
                'name' => $name,
                'phone' => $phone,
                'raw_phone_present' => $rawPhone,
                'rows' => [$row],
                'prefill' => FormPrefillSanitizer::cleanWith($this->known, $prefill),
            ]);
        }

        foreach ($groups as $index) {
            $this->closeGroup($this->documents[$index]);
        }
    }

    /**
     * A group's own checks: every signer's address, two rows naming the same
     * person, and value columns that disagree.
     */
    private function closeGroup(array &$document): void
    {
        $bad = [];
        foreach ($document['signers'] as $signer) {
            if (! $this->isEmail($signer['email'] ?? '')) {
                $bad[] = $signer['row'];
            }
        }
        if ($bad !== []) {
            // One unusable address fails the whole document: a round that
            // quietly leaves somebody out is worse than one that does not go.
            $this->invalidCount += count($bad);
            $this->fail($document, self::INVALID_EMAIL, [], $bad);
        }

        $seen = [];
        foreach ($document['signers'] as $signer) {
            if ($signer['email'] === null) {
                continue;
            }
            $person = $signer['email']."\n".SignerNameMatcher::normalize($signer['name']);
            if (isset($seen[$person])) {
                $this->note($document, self::DUPLICATE_SIGNER, ['row' => $seen[$person]], [$seen[$person], $signer['row']]);

                continue;
            }
            $seen[$person] = $signer['row'];
        }

        $merged = [];
        $firstRow = [];
        $conflicts = [];
        foreach ($document['raw_prefills'] as [$row, $raw]) {
            foreach (FormPrefillSanitizer::cleanWith($this->known, $raw) as $fieldId => $value) {
                if (SigningFlowService::isBlankAnswer($value)) {
                    continue;
                }
                if (! array_key_exists($fieldId, $merged)) {
                    $merged[$fieldId] = $value;
                    $firstRow[$fieldId] = $row;

                    continue;
                }
                if (! $this->sameValue($merged[$fieldId], $value)) {
                    $conflicts[$fieldId][] = $row;
                }
            }
        }
        foreach ($conflicts as $fieldId => $rows) {
            $column = (string) ($this->known[$fieldId]['name'] ?? $fieldId);
            $this->note($document, self::GROUP_VALUES_CONFLICT, ['column' => $column], [$firstRow[$fieldId], ...$rows]);
        }

        $document['prefill'] = $merged;
        unset($document['raw_prefills']);
        if ($document['signers'] !== []) {
            $first = $document['signers'][0];
            $document['email'] = $first['email'];
            $document['name'] = $first['name'];
            $document['phone'] = $first['phone'];
        }
    }

    /** Build the document as the send would, and read its chain. */
    private function check(array &$document): void
    {
        if ($this->routes && $document['error'] === null) {
            $this->route($document);
        }

        $status = self::STATUS_READY;
        foreach ($document['issues'] as $issue) {
            if ($issue['severity'] === self::SEVERITY_ERROR) {
                $status = self::STATUS_ERROR;

                break;
            }
            if ($issue['severity'] === self::SEVERITY_WARNING) {
                $status = self::STATUS_WARNING;
            }
        }
        $document['status'] = $status;
    }

    private function route(array &$document): void
    {
        $slots = $this->builder->slots();
        $isGroup = $document['kind'] === 'group';
        $built = $isGroup
            ? $this->builder->grouped($document['prefill'], array_map(fn (array $signer) => [
                'email' => $signer['email'],
                'name' => $signer['name'],
                'phone' => $signer['phone'],
            ], $document['signers']))
            : $this->builder->ungrouped($document['prefill'], $document['email'], $document['phone'], $document['name']);

        if ($built['extra'] > 0) {
            $this->fail($document, self::TOO_MANY_SIGNERS, [
                'count' => count($document['signers']),
                'max' => count($slots),
                'steps' => $this->routed->count(),
                'plan_max' => $this->planMax(),
            ], array_column(array_slice($document['signers'], count($slots)), 'row'));
        }
        foreach ($built['missing_required'] as $slotIndex) {
            $this->fail($document, self::SIGNER_EMAIL_MISSING, ['step' => $this->slotName($slots[$slotIndex] ?? null)], []);
        }

        $plan = SigningFlowService::planSteps($this->routed, $built['data'], $built['recipient_email'], $built['addressing']);

        if ($document['error'] === null) {
            $refusal = SigningFlowService::planRefusal($plan);
            if ($refusal !== null) {
                $this->refuse($document, $refusal);
            }
        }

        $shared = false;
        $otpBySms = false;
        foreach ($plan as $entry) {
            $signerRow = $this->signerRow($document, $entry);
            if ($entry['status'] === SigningFlowService::PLAN_SKIPPED) {
                $document['skipped_signers']++;
                $this->note($document, self::OPTIONAL_SIGNER_SKIPPED, ['step' => $this->stepName($entry)], []);
            }
            if ($entry['status'] !== SigningFlowService::PLAN_WILL_SEND) {
                $document['chain'][] = $this->chainEntry($entry, $signerRow);

                continue;
            }

            foreach ($entry['warnings'] as $warning) {
                $code = $warning === self::PHONE_MISSING_FOR_SMS && $this->phoneDidNotParse($document, $entry)
                    ? self::PHONE_UNPARSEABLE
                    : $warning;
                if (isset(self::SEVERITIES[$code])) {
                    $this->note($document, $code, ['step' => $this->stepName($entry)], $signerRow !== null ? [$signerRow] : []);
                }
            }
            if (is_int($entry['shared_email'])) {
                $shared = true;
                $step = $entry['step'];
                if ($step->require_identity_verification && is_string($entry['sms_phone'])) {
                    $otpBySms = true;
                }
            }
            $document['chain'][] = $this->chainEntry($entry, $signerRow);
        }

        if ($shared) {
            $this->note($document, self::SHARED_EMAIL, [], []);
        }
        if ($otpBySms) {
            $this->note($document, self::OTP_SMS_FOR_SHARED_EMAIL, [], []);
        }
    }

    /**
     * Why the planner would not start this document's round, in the sheet's
     * terms.
     *
     * A step the form itself cannot address — a fixed address that is not one,
     * an email-field step with no field — is the form's problem, not the
     * row's: every document of the batch hits it, so the estimate refuses the
     * batch (see hasFormProblem()) and a send that comes anyway fails it, as
     * it always has.
     *
     * @param array{reason:string,entry:?array<string,mixed>} $refusal
     */
    private function refuse(array &$document, array $refusal): void
    {
        $entry = $refusal['entry'];
        if ($refusal['reason'] !== SigningFlowService::REFUSAL_UNRESOLVABLE || $entry === null) {
            $this->fail($document, self::ROUTES_NOWHERE, [], []);

            return;
        }

        $formCaused = $entry['mode'] === FormSigningStep::ASSIGNMENT_FIXED
            || ($entry['mode'] === FormSigningStep::ASSIGNMENT_FROM_FIELD && ! filled($entry['field_id']));
        if ($formCaused) {
            $this->fail($document, self::ROUTES_NOWHERE, [], [], rowCaused: false);

            return;
        }

        $row = $this->signerRow($document, $entry);
        if ($entry['error_code'] === 'invalid_email') {
            $this->fail($document, self::INVALID_EMAIL, [], $row !== null ? [$row] : []);

            return;
        }

        $this->fail($document, self::SIGNER_EMAIL_MISSING, ['step' => $this->stepName($entry)], []);
    }

    private function checkBatch(): void
    {
        if (! $this->routes || $this->grouped || count($this->builder->slots()) < 2) {
            return;
        }
        foreach ($this->documents as $document) {
            if ($document['kind'] !== 'group') {
                $this->batchIssues[] = $this->issue(self::SAME_ADDRESS_ALL_STEPS, ['slots' => count($this->builder->slots())], []);

                return;
            }
        }
    }

    /** @return iterable<array{0:array<string,mixed>,1:?array<string,mixed>}> */
    private function allIssues(): iterable
    {
        foreach ($this->batchIssues as $issue) {
            yield [$issue, null];
        }
        foreach ($this->documents as $document) {
            foreach ($document['issues'] as $issue) {
                yield [$issue, $document];
            }
        }
    }

    private function presentDocument(array $document): array
    {
        if ($document['chain'] !== []) {
            $signers = $document['chain'];
        } else {
            $signers = [];
            $people = $document['kind'] === 'group'
                ? $document['signers']
                : [['email' => $document['email'], 'name' => $document['name'], 'phone' => $document['phone'], 'row' => $document['rows'][0] ?? null]];
            foreach ($people as $index => $person) {
                $signers[] = [
                    'order' => $index + 1,
                    'label' => null,
                    'name' => $person['name'],
                    'email' => $person['email'],
                    'phone' => $person['phone'],
                    'channel' => null,
                    'status' => null,
                    'action' => null,
                    'mode' => null,
                    'optional' => false,
                    'fixed' => false,
                    'row' => $person['row'],
                ];
            }
        }

        return [
            'key' => 'd'.$document['ordinal'],
            'kind' => $document['kind'],
            'title' => $document['title'],
            'group' => $document['group'],
            'rows' => $document['rows'],
            'signers' => $signers,
            // The values this document's copy will carry, so the review list
            // can show them against the people who sign it.
            'prefill' => (array) ($document['prefill'] ?? []),
            'status' => $document['status'],
            'error' => $document['error']['code'] ?? null,
            'dispatched' => self::dispatches($document),
            'issues' => array_map(fn (array $issue) => $this->presentIssue($issue, $document), $document['issues']),
        ];
    }

    private function presentIssue(array $issue, ?array $document): array
    {
        return [
            'code' => $issue['code'],
            'severity' => $issue['severity'],
            'rows' => $issue['rows'],
            'group' => $document['group'] ?? null,
            'document' => $document !== null ? 'd'.$document['ordinal'] : null,
            'step_label' => isset($issue['params']['step']) ? (string) $issue['params']['step'] : null,
            'field_label' => isset($issue['params']['column']) ? (string) $issue['params']['column'] : null,
            'params' => $issue['params'],
            'message' => self::message($issue['code'], $issue['params']),
        ];
    }

    /**
     * An issue in words, in the request's language.
     *
     * Kept with the batch row of a document that was not sent, so the history
     * says why without the check being run again.
     *
     * @param array<string,mixed> $params
     */
    public static function message(string $code, array $params = []): string
    {
        $scalars = array_filter($params, fn ($value) => is_scalar($value));
        $message = (string) trans('messages.bulk_send.preflight.'.$code, $scalars);
        if ($code === self::TOO_MANY_SIGNERS) {
            // Where the fix is: more signing steps on the form, as far as the
            // plan allows. Counted against every step, not only the signer
            // slots, because that is what the plan limits.
            $planMax = $params['plan_max'] ?? null;
            $hint = match (true) {
                $planMax === null => trans('messages.bulk_send.preflight.too_many_signers_hint_unlimited'),
                $planMax > (int) ($params['steps'] ?? 0) => trans('messages.bulk_send.preflight.too_many_signers_hint', ['plan_max' => $planMax]),
                default => trans('messages.bulk_send.preflight.too_many_signers_hint_plan_full', ['plan_max' => $planMax]),
            };
            $message = trim($message.' '.$hint);
        }

        return $message;
    }

    private function chainEntry(array $entry, ?int $row): array
    {
        return [
            'order' => $this->positions[$entry['step_id']] ?? null,
            'label' => $entry['label'],
            'name' => $entry['name'],
            'email' => $entry['email'],
            'phone' => $entry['phone'],
            'channel' => $entry['channel'],
            'status' => $entry['status'],
            'action' => $entry['action'],
            'mode' => $entry['mode'],
            'optional' => (bool) $entry['is_optional'],
            'fixed' => $entry['mode'] === FormSigningStep::ASSIGNMENT_FIXED,
            'row' => $row,
        ];
    }

    /** The sheet row of the person a step goes to, if a row named them. */
    private function signerRow(array $document, array $entry): ?int
    {
        if ($entry['mode'] === FormSigningStep::ASSIGNMENT_FIXED) {
            return null;
        }
        if ($document['kind'] === 'group') {
            $index = $this->stepSigner[$entry['step_id']] ?? 0;

            return $document['signers'][$index]['row'] ?? null;
        }

        return $document['rows'][0] ?? null;
    }

    /** The sheet had a number for this step's person, and it was not one. */
    private function phoneDidNotParse(array $document, array $entry): bool
    {
        if ($entry['mode'] === FormSigningStep::ASSIGNMENT_FIXED) {
            return false;
        }
        if ($document['kind'] === 'group') {
            $signer = $document['signers'][$this->stepSigner[$entry['step_id']] ?? 0] ?? null;

            return $signer !== null && $signer['raw_phone_present'] && $signer['phone'] === null;
        }

        return $document['raw_phone_present'] && $document['phone'] === null;
    }

    private function stepName(array $entry): string
    {
        $label = trim((string) ($entry['label'] ?? ''));

        return $label !== '' ? $label : (string) ($this->positions[$entry['step_id']] ?? $entry['routing_order']);
    }

    private function slotName(?array $slot): string
    {
        if ($slot === null) {
            return '';
        }
        $label = trim((string) ($slot['label'] ?? ''));
        if ($label !== '') {
            return $label;
        }
        foreach ($slot['steps'] as $step) {
            if ($step->action !== FormSigningStep::ACTION_CC) {
                return (string) ($this->positions[(int) $step->id] ?? $step->routing_order);
            }
        }

        return '';
    }

    private function planMax(): ?int
    {
        if (! $this->planMaxRead) {
            $this->planMaxRead = true;
            $workspace = $this->form->workspace;
            $this->planMax = $workspace !== null ? PlanPolicy::maxSigningSteps($workspace) : null;
        }

        return $this->planMax;
    }

    /** @param list<int> $rows */
    private function fail(array &$document, string $code, array $params, array $rows, bool $rowCaused = true): void
    {
        $document['issues'][] = $this->issue($code, $params, $rows);
        $document['error'] ??= ['code' => $code, 'params' => $params, 'row_caused' => $rowCaused];
    }

    /** @param list<int> $rows */
    private function note(array &$document, string $code, array $params, array $rows): void
    {
        $document['issues'][] = $this->issue($code, $params, $rows);
    }

    /** @param list<int> $rows */
    private function issue(string $code, array $params, array $rows): array
    {
        return [
            'code' => $code,
            'severity' => self::SEVERITIES[$code] ?? self::SEVERITY_INFO,
            'params' => $params,
            'rows' => array_values(array_unique(array_map('intval', $rows))),
        ];
    }

    private function newDocument(string $kind, array $attributes): array
    {
        return array_merge([
            'ordinal' => count($this->documents),
            'kind' => $kind,
            'contact_id' => null,
            'title' => null,
            'group' => null,
            'group_key' => null,
            'rows' => [],
            'email' => null,
            'name' => null,
            'phone' => null,
            'raw_phone_present' => false,
            'signers' => [],
            'prefill' => [],
            'issues' => [],
            'error' => null,
            'stored' => true,
            'chain' => [],
            'skipped_signers' => 0,
            'status' => self::STATUS_READY,
        ], $attributes);
    }

    private function rowNumber(mixed $row, int $fallback): int
    {
        if (is_int($row) && $row >= 1) {
            return $row;
        }
        if (is_string($row) && ctype_digit($row) && (int) $row >= 1) {
            return (int) $row;
        }

        return $fallback;
    }

    private function normalizeEmail(mixed $email): string
    {
        return is_scalar($email) ? mb_strtolower(trim((string) $email)) : '';
    }

    private function isEmail(?string $email): bool
    {
        return $email !== null && $email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
    }

    private function cleanName(mixed $name): ?string
    {
        if (! is_scalar($name)) {
            return null;
        }
        $name = trim(preg_replace('/[\s\p{Z}]+/u', ' ', (string) $name) ?? (string) $name);

        return $name === '' ? null : mb_substr($name, 0, 255);
    }

    /** @return array{0:?string,1:bool} E.164 (or null), and whether the sheet had a number at all */
    private function phone(mixed $raw): array
    {
        if (! is_scalar($raw)) {
            return [null, false];
        }
        $raw = trim((string) $raw);
        if ($raw === '') {
            return [null, false];
        }
        if (! array_key_exists($raw, $this->phoneCache)) {
            $this->phoneCache[$raw] = PhoneNumber::parse($raw)?->e164;
        }

        return [$this->phoneCache[$raw], true];
    }

    private function sameValue(mixed $a, mixed $b): bool
    {
        if (is_scalar($a) && is_scalar($b)) {
            return trim((string) $a) === trim((string) $b);
        }

        return json_encode($a) === json_encode($b);
    }
}
