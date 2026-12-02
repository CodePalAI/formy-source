<?php

namespace App\Models;

use App\Services\Messaging\PhoneNumber;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * Somebody this workspace sends documents to.
 *
 * Separate from FormSubmissionParticipant on purpose. A participant is a
 * historical fact — who was asked, at what address, on what date — and editing
 * a contact must never reach back and alter what a signed record says. This is
 * the mutable address book; that is the immutable evidence.
 */
class Contact extends Model
{
    use HasFactory;

    /**
     * Prefill values carried onto this contact for one bulk send, and never
     * stored.
     *
     * Somebody who is both in a chosen group and on an uploaded sheet is served
     * by their contact record, which carries no values; the sheet's values are
     * carried across here so their document does not go out blank. See
     * `BulkSendController::resolveRecipients`.
     *
     * Declared rather than set dynamically on purpose. PHP only routes an
     * assignment through `__set` when the property is inaccessible, and
     * Eloquent's `__set` forwards to `setAttribute()` — so a dynamic
     * `$contact->bulkSendPrefill = [...]` would land in the attribute bag, mark
     * the model dirty, and make the next `save()` anywhere in the send path try
     * to write a `bulk_send_prefill` column that does not exist. Nothing saves a
     * contact mid-send today, which is exactly why that would be found late.
     */
    public ?array $bulkSendPrefill = null;

    protected $fillable = [
        'workspace_id',
        'email',
        'name',
        'phone',
        'company',
        'locale',
        'notes',
    ];

    protected static function booted(): void
    {
        // Normalised at the model rather than in each caller. An address book
        // is written to from a form, a CSV import and an API, and a contact
        // saved as "Dana@Example.com " from one path would sit alongside
        // "dana@example.com" from another and defeat the unique index that is
        // supposed to stop exactly that.
        static::saving(function (self $contact) {
            if (filled($contact->email)) {
                $contact->email = mb_strtolower(trim($contact->email));
            }

            if (filled($contact->phone)) {
                // Kept as typed if unparseable rather than discarded: a number
                // we cannot dial is still worth showing a human, who can fix
                // it. Sending validates separately.
                $contact->phone = PhoneNumber::parse($contact->phone)?->e164 ?? trim($contact->phone);
            }
        });
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function groups(): BelongsToMany
    {
        return $this->belongsToMany(ContactGroup::class, 'contact_group_members');
    }

    /** @param Builder<self> $query */
    public function scopeForWorkspace(Builder $query, int $workspaceId): Builder
    {
        return $query->where('workspace_id', $workspaceId);
    }

    /**
     * Free-text search across the fields a human would actually recall.
     *
     * Two cross-driver traps live here, both invisible to a suite that runs on
     * SQLite while production runs Postgres.
     *
     * First, case: SQLite's LIKE folds ASCII case and Postgres's does not, so
     * searching "acme" for a company stored as "Acme" passed every test and
     * would have returned nothing to a real user. Hence ILIKE on Postgres.
     * Hebrew is unaffected either way — it has no case — so this would only
     * ever have half-worked, on Latin-script names, which is the kind of
     * broken nobody bothers reporting.
     *
     * Second, escaping: LIKE has no default escape character in SQLite, so the
     * usual backslash convention matches a literal backslash there and finds
     * nothing. An explicit ESCAPE clause with a character that needs no
     * quoting works identically everywhere.
     *
     * @param Builder<self> $query
     */
    public function scopeSearch(Builder $query, ?string $term): Builder
    {
        $term = trim((string) $term);

        if ($term === '') {
            return $query;
        }

        // The escape char itself must be escaped first, or "50!" would eat the
        // character after it.
        $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term);
        $like = '%' . $escaped . '%';

        // Derived from the driver, never from user input.
        $operator = $query->getConnection()->getDriverName() === 'pgsql' ? 'ILIKE' : 'LIKE';

        return $query->where(function (Builder $inner) use ($like, $operator) {
            foreach (['name', 'email', 'company', 'phone'] as $index => $column) {
                $sql = sprintf('%s %s ? ESCAPE \'!\'', $column, $operator);

                $index === 0
                    ? $inner->whereRaw($sql, [$like])
                    : $inner->orWhereRaw($sql, [$like]);
            }
        });
    }

    /** Can this contact be reached on a phone channel? */
    public function hasUsablePhone(): bool
    {
        return PhoneNumber::isValid($this->phone);
    }
}
