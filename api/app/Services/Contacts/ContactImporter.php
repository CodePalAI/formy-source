<?php

namespace App\Services\Contacts;

use App\Models\Contact;
use App\Models\ContactGroup;
use App\Models\Workspace;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

/**
 * Bulk-loads an address book from a spreadsheet.
 *
 * The rows arrive already mapped to field names — the client owns the "which
 * column is the email" question because that is a decision the user makes by
 * looking at their own file, and a round trip per guess would make the mapping
 * step unusable.
 *
 * Three rules shape everything here, and each one exists because the obvious
 * alternative loses somebody's data:
 *
 * 1. A bad row fails alone. Rejecting a 400-line file because line 212 has a
 *    typo hands the user a problem they can only solve by bisecting their own
 *    spreadsheet, so every row is judged on its own and the failures come back
 *    addressed by line number.
 * 2. A duplicate inside the file collapses before it reaches the database.
 *    Otherwise the same address appears twice in one upload, the second write
 *    silently overwrites the first, and the reported "created" count is a lie.
 * 3. An unusable phone costs the phone, not the contact. This is the opposite
 *    of the single-contact form, which rejects outright — there a human is
 *    looking at the field and can fix it in a second, here the alternative is
 *    dropping a real person from the book over a landline in a column they may
 *    not even have meant to map.
 */
class ContactImporter
{
    /** Overwrite what is on file with what is in the sheet. */
    public const STRATEGY_UPDATE = 'update';

    /** Leave existing contacts exactly as they are. */
    public const STRATEGY_SKIP = 'skip';

    /** Write only into fields that are currently empty. */
    public const STRATEGY_FILL = 'fill';

    public const STRATEGIES = [
        self::STRATEGY_UPDATE,
        self::STRATEGY_SKIP,
        self::STRATEGY_FILL,
    ];

    /**
     * The upper bound on one request.
     *
     * Not a limit on how much can be imported — the client chunks larger files
     * — but on how much work one HTTP request commits to, so a 50k-row paste
     * cannot hold a transaction open past the request timeout and roll the
     * whole thing back after two minutes of the user watching a spinner.
     */
    public const MAX_ROWS = 1000;

    /** Fields a spreadsheet may supply, in export order. */
    public const FIELDS = ['name', 'email', 'phone', 'company', 'notes', 'locale'];

    /**
     * @param array<int,array<string,mixed>> $rows     each keyed by field name, plus an optional `_line`
     * @param array<int,int|string>          $groupIds groups every imported contact joins
     *
     * @return array{created:int,updated:int,skipped:int,failed:array<int,array<string,mixed>>,warnings:array<int,array<string,mixed>>}
     */
    public function import(
        Workspace $workspace,
        array $rows,
        array $groupIds = [],
        string $strategy = self::STRATEGY_UPDATE,
    ): array {
        $groupIds = $this->ownedGroupIds($workspace, $groupIds);

        $result = ['created' => 0, 'updated' => 0, 'skipped' => 0, 'failed' => [], 'warnings' => []];

        // Prepared before any writing so a file that is malformed throughout
        // reports every bad line at once. Validating inside the write loop
        // would report the first failure and leave the user to discover the
        // rest one re-upload at a time.
        [$prepared, $result['failed'], $result['warnings']] = $this->prepare($rows);

        if ($prepared === []) {
            return $result;
        }

        DB::transaction(function () use ($workspace, $prepared, $groupIds, $strategy, &$result) {
            // One query rather than one per row: a 1000-row import otherwise
            // spends its entire budget on existence checks.
            $existing = Contact::forWorkspace($workspace->id)
                ->whereIn('email', array_keys($prepared))
                ->get()
                ->keyBy('email');

            foreach ($prepared as $email => $row) {
                $contact = $existing->get($email);

                if ($contact === null) {
                    $contact = Contact::create(array_merge($row, [
                        'workspace_id' => $workspace->id,
                        'email' => $email,
                    ]));

                    $result['created']++;
                } elseif ($strategy === self::STRATEGY_SKIP) {
                    $result['skipped']++;

                    // Still joins the groups. Someone importing "the 2026
                    // suppliers list" with skip-existing means "do not touch
                    // their details", not "leave half of them out of the
                    // group I am building".
                    $this->joinGroups($contact, $groupIds);

                    continue;
                } else {
                    $changes = $strategy === self::STRATEGY_FILL
                        ? array_filter($row, fn ($value, $field) => blank($contact->{$field}), ARRAY_FILTER_USE_BOTH)
                        : $row;

                    // "Fill in the blanks" leaves a fully-filled contact alone,
                    // and counting that as an update reports hundreds of writes
                    // that never happened. It is the same outcome as the skip
                    // strategy, so it is counted the same way.
                    if ($changes === []) {
                        $result['skipped']++;
                    } else {
                        $contact->fill($changes)->save();
                        $result['updated']++;
                    }
                }

                $this->joinGroups($contact, $groupIds);
            }
        });

        return $result;
    }

    /**
     * Validate and de-duplicate, keyed by the normalised address.
     *
     * @param array<int,array<string,mixed>> $rows
     *
     * @return array{0:array<string,array<string,mixed>>,1:array<int,array<string,mixed>>,2:array<int,array<string,mixed>>}
     */
    private function prepare(array $rows): array
    {
        $prepared = [];
        $failed = [];
        $warnings = [];

        foreach ($rows as $index => $row) {
            // The line as it appears in the user's spreadsheet, not our array
            // offset. An error report they cannot navigate by is barely an
            // error report — they have to find the row themselves.
            $line = (int) ($row['_line'] ?? $index + 2);

            $values = $this->pluckFields($row);
            $email = mb_strtolower(trim((string) ($values['email'] ?? '')));

            if ($email === '') {
                $failed[] = ['line' => $line, 'email' => null, 'reason' => 'email_missing'];

                continue;
            }

            if (Validator::make(['email' => $email], ['email' => ['email:filter', 'max:255']])->fails()) {
                $failed[] = ['line' => $line, 'email' => $email, 'reason' => 'email_invalid'];

                continue;
            }

            if (isset($prepared[$email])) {
                // Reported rather than silently collapsed: the same address
                // twice in one sheet usually means two different people were
                // pasted over each other, and only the author can tell.
                $warnings[] = ['line' => $line, 'email' => $email, 'reason' => 'duplicate_in_file'];
            }

            $values['email'] = $email;

            if (filled($values['phone'] ?? null) && ! PhoneNumber::isValid($values['phone'])) {
                $warnings[] = ['line' => $line, 'email' => $email, 'reason' => 'phone_unusable'];
                unset($values['phone']);
            }

            if (filled($values['locale'] ?? null) && ! in_array($values['locale'], ['he', 'en'], true)) {
                unset($values['locale']);
            }

            // A later row wins, matching how a person reads a spreadsheet:
            // the correction is normally underneath the thing it corrects.
            $prepared[$email] = array_merge($prepared[$email] ?? [], $values);
        }

        return [$prepared, $failed, $warnings];
    }

    /**
     * @param array<string,mixed> $row
     *
     * @return array<string,string>
     */
    private function pluckFields(array $row): array
    {
        $values = [];

        foreach (self::FIELDS as $field) {
            $value = $row[$field] ?? null;
            $value = is_scalar($value) ? trim((string) $value) : '';

            if ($value === '') {
                continue;
            }

            // Length is trimmed rather than rejected. A note running past the
            // column limit is not a reason to refuse the person it is about.
            $values[$field] = mb_substr($value, 0, $field === 'notes' ? 2000 : 255);
        }

        return $values;
    }

    /**
     * @param array<int,int> $groupIds
     */
    private function joinGroups(Contact $contact, array $groupIds): void
    {
        if ($groupIds === []) {
            return;
        }

        // Attach without detaching: importing a supplier list must not quietly
        // remove those people from every other group they belong to.
        $contact->groups()->syncWithoutDetaching($groupIds);
    }

    /**
     * @param array<int,int|string> $groupIds
     *
     * @return array<int,int>
     */
    private function ownedGroupIds(Workspace $workspace, array $groupIds): array
    {
        if ($groupIds === []) {
            return [];
        }

        return ContactGroup::forWorkspace($workspace->id)
            ->whereIn('id', $groupIds)
            ->pluck('id')
            ->all();
    }
}
