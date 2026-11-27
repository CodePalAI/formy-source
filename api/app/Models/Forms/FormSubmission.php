<?php

namespace App\Models\Forms;

use App\Events\Models\FormSubmissionDeleting;
use App\Events\Models\FormSubmissionSaved;
use App\Events\Models\FormSubmissionUpdating;
use App\Exceptions\SubmissionRevisionException;
use App\Models\Evidence\EvidenceRequest;
use App\Models\Payments\FormPayment;
use App\Service\Forms\Submissions\SubmissionJsonPreserver;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Forms\Submissions\SubmissionSemanticState;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class FormSubmission extends Model
{
    use HasFactory;

    public const STATUS_PARTIAL = 'partial';
    public const STATUS_COMPLETED = 'completed';

    /**
     * Routing state — a separate axis from `status`.
     *
     * A submission is `completed` the moment the respondent finishes, while
     * its chain may stay `in_progress` for days afterwards. Folding the two
     * together would break the signed-submission meter and the existing
     * completed/partial filter, both of which read `status`.
     *
     * Null means "no signing flow", which is every row that predates this
     * feature.
     */
    public const ROUTING_IN_PROGRESS = 'in_progress';
    public const ROUTING_COMPLETED = 'completed';
    public const ROUTING_CHANGES_REQUESTED = 'changes_requested';
    public const ROUTING_DECLINED = 'declined';
    public const ROUTING_EXPIRED = 'expired';
    public const ROUTING_CANCELLED = 'cancelled';

    protected $fillable = [
        'data',
        'completion_time',
        'status',
        'is_signed',
        'meta',
        'public_id',
        'routing_status',
        'current_routing_order',
        'revision',
        'routing_started_at',
        'routing_completed_at',
        'evidence_chain_heads',
        'form_structure_hash',
    ];

    /**
     * Mirror the `revision` column default in memory.
     *
     * A database default only materialises on reload, so without this a
     * freshly created submission reports `revision === null`. Every routing
     * query filters on `revision`, and a null there matches no participant
     * rows at all — the flow would look empty instead of failing loudly.
     */
    protected $attributes = [
        'revision' => 0,
        'submission_revision' => 1,
    ];

    protected $hidden = [
        'completed_at',
    ];

    protected function casts(): array
    {
        return [
            'data' => 'array',
            'completion_time' => 'integer',
            'completed_at' => 'datetime',
            'is_signed' => 'boolean',
            'meta' => 'array',
            'evidence_chain_heads' => 'array',
            'public_id' => 'string',
            'current_routing_order' => 'integer',
            'revision' => 'integer',
            'submission_revision' => 'integer',
            'routing_started_at' => 'datetime',
            'routing_completed_at' => 'datetime',
        ];
    }

    /**
     * Determine whether a submission payload carries at least one non-empty
     * digital signature, based on the form's `signature`-type properties.
     *
     * Single source of truth for the `is_signed` flag (written at save time in
     * {@see \App\Jobs\Form\StoreFormSubmissionJob}) and the signed-submission
     * plan meter ({@see \App\Service\Plans\PlanPolicy::signedSubmissionsUsed()}).
     * Unsigned submissions are unlimited on every tier — only signed ones are
     * metered.
     */
    public static function dataContainsSignature(Form $form, ?array $data): bool
    {
        if (empty($data)) {
            return false;
        }

        foreach ((array) $form->properties as $property) {
            if (($property['type'] ?? null) !== 'signature') {
                continue;
            }
            $id = $property['id'] ?? null;
            if ($id === null || ! array_key_exists($id, $data)) {
                continue;
            }
            $value = $data[$id];
            if (is_string($value) ? trim($value) !== '' : ! empty($value)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Compute a deterministic SHA-256 digest of the submitted answers.
     *
     * Binds the signed content to the evidence trail: re-hashing the stored
     * `data` later and comparing it against
     * `meta.signature_evidence.document_hash` detects any post-submission
     * tampering — the tamper-evidence property the Israeli Electronic
     * Signature Law (5761-2001) attaches to a "secure" electronic signature,
     * and exactly the assurance an insurer's outsourcing/cyber review expects.
     *
     * The digest is order-independent for object keys (associative arrays are
     * recursively key-sorted) while list order is preserved, so re-serialising
     * the same answers never changes the hash.
     */
    public static function computeDocumentHash(?array $data): string
    {
        $canonical = $data ?? [];
        self::canonicalizeForHash($canonical);

        return hash('sha256', (string) json_encode(
            $canonical,
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
        ));
    }

    /**
     * Recursively key-sort associative arrays in place while preserving the
     * order of list arrays, yielding a canonical structure for hashing.
     */
    private static function canonicalizeForHash(array &$data): void
    {
        foreach ($data as &$value) {
            if (is_array($value)) {
                self::canonicalizeForHash($value);
            }
        }
        unset($value);

        if (! array_is_list($data)) {
            ksort($data);
        }
    }

    /**
     * The event map for the model.
     *
     * @var array
     */
    protected $dispatchesEvents = [
        'deleting' => FormSubmissionDeleting::class,
        'saved' => FormSubmissionSaved::class,
        'updating' => FormSubmissionUpdating::class,
    ];

    private bool $relatedSemanticChange = false;

    public function submissionEtag(): string
    {
        return SubmissionRevision::ownerEtag($this);
    }

    public function initializePublicIdentifier(): string
    {
        if ($this->public_id) {
            return $this->public_id;
        }

        $identifier = $this->getConnection()->transaction(function (): string {
            $current = $this->newQueryWithoutRelationships()->whereKey($this->id)
                ->where('form_id', $this->form_id)->lockForUpdate()->firstOrFail();
            if (!$current->public_id) {
                $identifier = \Illuminate\Support\Str::uuid()->toString();
                $current->newModelQuery()->forRevisionCheckedModel($current)
                    ->whereNull('public_id')->update(['public_id' => $identifier]);

                return $identifier;
            }

            return $current->public_id;
        });
        $this->public_id = $identifier;
        $this->syncOriginalAttribute('public_id');

        return $identifier;
    }

    public function markRelatedSubmissionChanged(): void
    {
        if ($this->getConnection()->transactionLevel() === 0) {
            throw new \LogicException('Related response changes require the locked response transaction.');
        }
        $this->relatedSemanticChange = true;
    }

    public function hasRelatedSubmissionChange(): bool
    {
        return $this->relatedSemanticChange;
    }

    public function newEloquentBuilder($query): FormSubmissionBuilder
    {
        return new FormSubmissionBuilder($query);
    }

    protected function setKeysForSaveQuery($query)
    {
        return parent::setKeysForSaveQuery($query)->forRevisionCheckedModel($this);
    }

    protected function performInsert(Builder $query)
    {
        return parent::performInsert($query->forRevisionCreationModel($this));
    }

    public function save(array $options = [])
    {
        $attributes = $this->getAttributes();
        $original = $this->getRawOriginal();
        $changes = $this->getChanges();
        $exists = $this->exists;
        $recentlyCreated = $this->wasRecentlyCreated;
        $relatedChange = $this->relatedSemanticChange;

        try {
            return $this->saveWithRevision($options);
        } catch (\Throwable $exception) {
            $this->setRawAttributes($attributes);
            $this->original = $original;
            $this->changes = $changes;
            $this->exists = $exists;
            $this->wasRecentlyCreated = $recentlyCreated;
            $this->relatedSemanticChange = $relatedChange;
            throw $exception;
        }
    }

    private function saveWithRevision(array $options): bool
    {
        if (!$this->exists) {
            if ($this->getKey() !== null) {
                throw new \LogicException('New responses cannot reuse a selected identity.');
            }
            $this->submission_revision = 1;

            return $this->getConnection()->transaction(function () use ($options): bool {
                if (!parent::save($options)) {
                    throw new \RuntimeException('Response persistence was cancelled.');
                }

                return true;
            });
        }
        foreach (SubmissionSemanticState::IDENTITY as $key) {
            if ($this->isDirty($key)) {
                throw new \LogicException('An existing response identity cannot be reassigned.');
            }
        }
        $this->submission_revision = $this->getRawOriginal('submission_revision');
        foreach (['data', 'meta', 'evidence_chain_heads'] as $key) {
            if ($this->isDirty($key)) {
                $this->attributes[$key] = SubmissionJsonPreserver::preserve(
                    $this->getConnection(),
                    $this->getRawOriginal($key),
                    $this->attributes[$key],
                );
            }
        }
        if (!$this->isDirty() && !$this->relatedSemanticChange) {
            return true;
        }

        return $this->getConnection()->transaction(function () use ($options) {
            $current = $this->lockCurrentSubmission();
            foreach (['data', 'meta', 'evidence_chain_heads'] as $key) {
                if ($this->isDirty($key) && $this->getRawOriginal($key) !== $current->getRawOriginal($key)) {
                    throw new SubmissionRevisionException('submission_revision_conflict', 412);
                }
            }
            $changed = $this->relatedSemanticChange || SubmissionSemanticState::changed($this);
            if ($changed) {
                $this->submission_revision = SubmissionRevision::next($this->getRawOriginal('submission_revision'));
            }
            if ($current->status === self::STATUS_COMPLETED && $this->status === self::STATUS_PARTIAL) {
                throw new \LogicException('A completed response cannot become partial.');
            }
            if ($this->isDirty('completed_at')
                && ($current->completed_at !== null || $current->status === self::STATUS_COMPLETED)) {
                throw new \LogicException('First completion evidence cannot be rewritten.');
            }
            if (!parent::save($options)) {
                throw new \RuntimeException('Response persistence was cancelled.');
            }
            $this->relatedSemanticChange = false;

            return true;
        });
    }

    public function delete()
    {
        if (!$this->exists) {
            return null;
        }

        try {
            return $this->getConnection()->transaction(function () {
                $this->lockCurrentSubmission();
                if (parent::delete() !== true) {
                    throw new \RuntimeException('Response deletion was cancelled.');
                }

                return true;
            });
        } catch (\Throwable $exception) {
            $this->exists = true;
            throw $exception;
        }
    }

    public function replicate(?array $except = null)
    {
        throw new \LogicException('Response identity and signing evidence cannot be cloned.');
    }

    private function lockCurrentSubmission(): self
    {
        $current = $this->newQueryWithoutRelationships()
            ->whereKey($this->getRawOriginal('id'))
            ->where('form_id', $this->getRawOriginal('form_id'))
            ->lockForUpdate()->firstOrFail();
        SubmissionRevision::check($current, SubmissionRevision::parse($this->getRawOriginal('submission_revision')));

        return $current;
    }

    /**
     * RelationShips
     */
    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function participants(): HasMany
    {
        return $this->hasMany(FormSubmissionParticipant::class);
    }

    /**
     * Participants belonging to the current pass only.
     *
     * Every routing decision — who is next, is this group finished, may this
     * token act — is scoped to the live revision. Reading across all
     * revisions would let a superseded approval from an earlier pass satisfy
     * the current one.
     */
    public function currentParticipants(): HasMany
    {
        return $this->participants()->where('revision', $this->revision ?? 0);
    }

    public function evidenceRequest(): HasOne
    {
        return $this->hasOne(EvidenceRequest::class);
    }

    /** What this response owes, when its form takes a payment. */
    public function payment(): HasOne
    {
        return $this->hasOne(FormPayment::class, 'form_submission_id');
    }

    /**
     * Is a signing chain currently running on this submission?
     *
     * The guard for anything that would mutate `data` after the fact: an
     * editable-submissions link, a `database_fields_update` match, or an
     * owner-side edit. Rewriting a document people have already signed is
     * document substitution, however innocently it happens.
     */
    public function hasActiveSigningFlow(): bool
    {
        return in_array($this->routing_status, [
            self::ROUTING_IN_PROGRESS,
            self::ROUTING_CHANGES_REQUESTED,
        ], true);
    }

    /**
     * Is this document off-limits to the owner's own edits?
     *
     * Narrower than {@see hasActiveSigningFlow()} on purpose. A document out
     * for signature is not the owner's to change — other people have been
     * asked to put their name to specific words. But a document sent *back*
     * for correction is waiting on precisely that edit, and locking it there
     * would strand it forever: unable to be fixed, unable to be re-sent.
     */
    public function isLockedForOwnerEdits(): bool
    {
        if ($this->hasProtectedEvidence()) {
            return true;
        }

        // A document sent back is the one case where editing is the point.
        if ($this->routing_status === self::ROUTING_CHANGES_REQUESTED) {
            return false;
        }

        // Out for signature: people are looking at it right now, even if
        // nobody has answered yet.
        if ($this->routing_status === self::ROUTING_IN_PROGRESS) {
            return true;
        }

        // Otherwise the question is whether anybody's name is on this.
        //
        // Locking only while the chain runs would lift the lock at exactly
        // the moment the signatures exist, letting the owner rewrite text
        // their managers had approved. Locking on any routing at all goes too
        // far the other way: a flow cancelled before anyone acted is the
        // escape hatch for "wrong people, wrong text", and sealing that off
        // leaves the document dead — uneditable and unroutable.
        return $this->hasRecordedDecision();
    }

    /**
     * Is this document off-limits to writes from outside the dashboard?
     *
     * Stricter than the owner's own lock in one place: a document sent back
     * for correction stays closed here, because the correction is the
     * owner's to make and a respondent re-submitting underneath it would
     * overwrite the very fix the chain is waiting for.
     */
    public function isLockedForExternalWrites(): bool
    {
        return $this->hasProtectedEvidence() || $this->hasActiveSigningFlow() || $this->hasRecordedDecision();
    }

    /**
     * A completed response that carries signature evidence: what it says is
     * what was signed, so its respondent may no longer change it (Tomer,
     * 27.10). A draft is not signed yet and stays theirs to finish. The owner
     * may still edit it, and its PDF then says it was edited after signing.
     */
    public function isSignedForRespondent(): bool
    {
        return $this->status === self::STATUS_COMPLETED
            && ((bool) $this->is_signed || is_array(($this->meta ?? [])['signature_evidence'] ?? null));
    }

    /** The refusal a respondent's edit of a signed response gets, in the form's language. */
    public static function signedRespondentEditRefusal(?Form $form): \Illuminate\Http\JsonResponse
    {
        $locale = in_array($form?->language, ['he', 'en'], true) ? $form->language : null;

        return response()->json([
            'type' => 'error',
            'message' => trans('messages.public_form.signed_response_locked', [], $locale),
            'code' => 'signed_response_locked',
        ], 403);
    }

    /**
     * Protected evidence seals the answers the signer approved. Rewriting
     * them in place would show text that evidence never covered, so a
     * correction is a new signed response instead.
     */
    public function hasProtectedEvidence(): bool
    {
        return $this->evidenceRequest()->exists();
    }

    /**
     * Has anyone in the chain actually decided anything?
     */
    public function hasRecordedDecision(): bool
    {
        if (! $this->hasSigningChain()) {
            return false;
        }

        return $this->participants()
            ->where('revision', $this->revision)
            ->whereNotNull('decision')
            ->exists();
    }

    /**
     * Has this document ever been out for signature?
     *
     * The test for "somebody's name is on this", which is what should stop a
     * later public submission overwriting it — not whether a round happens to
     * be in flight right now.
     */
    public function hasSigningChain(): bool
    {
        return $this->routing_status !== null;
    }

    /**
     * Storage objects this submission owns, including uploads superseded by a
     * later edit. Used to clean up files that `data` alone no longer references.
     */
    public function storedFiles(): HasMany
    {
        return $this->hasMany(FormSubmissionFile::class);
    }

    /** Links emailed to continue this draft later ("שמירה והמשך אחר כך"). */
    public function resumeLinks(): HasMany
    {
        return $this->hasMany(FormResumeLink::class);
    }
}
