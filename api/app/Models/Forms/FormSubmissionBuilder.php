<?php

namespace App\Models\Forms;

use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Forms\Submissions\SubmissionSemanticState;
use App\Exceptions\SubmissionRevisionException;
use Illuminate\Database\Eloquent\Builder;
use LogicException;

class FormSubmissionBuilder extends Builder
{
    private ?FormSubmission $checkedModel = null;

    private ?FormSubmission $creatingModel = null;

    public function forRevisionCreationModel(FormSubmission $submission): static
    {
        if ($submission->exists || $submission->getKey() !== null) {
            throw new LogicException('Response creation requires a new generated identity.');
        }
        $this->creatingModel = $submission;

        return $this;
    }

    public function insert(array $values)
    {
        $this->assertCreation($values);

        return $this->query->insert($values);
    }

    public function insertGetId(array $values, $sequence = null)
    {
        $this->assertCreation($values);

        return $this->query->insertGetId($values, $sequence);
    }

    public function insertOrIgnore(array $values)
    {
        throw new LogicException('Response insertion requires native model creation.');
    }

    public function insertUsing(array $columns, $query)
    {
        throw new LogicException('Response insertion requires native model creation.');
    }

    public function insertOrIgnoreUsing(array $columns, $query)
    {
        throw new LogicException('Response insertion requires native model creation.');
    }

    public function updateOrInsert(array $attributes, array|callable $values = [])
    {
        throw new LogicException('Response upserts require the native matched-answer operation.');
    }

    public function truncate()
    {
        throw new LogicException('Response deletion requires the native deletion lifecycle.');
    }

    public function forRevisionCheckedModel(FormSubmission $submission): static
    {
        if (!$submission->exists || !$submission->getRawOriginal('id') || !$submission->getRawOriginal('form_id')) {
            throw new LogicException('Response persistence requires a loaded target.');
        }
        $this->checkedModel = clone $submission;

        return $this->whereKey($submission->getRawOriginal('id'))
            ->where('form_id', $submission->getRawOriginal('form_id'))
            ->where('submission_revision', SubmissionRevision::parse($submission->getRawOriginal('submission_revision')));
    }

    public function update(array $values)
    {
        $this->assertChecked();
        $candidate = clone $this->checkedModel;
        $original = $candidate->getRawOriginal();
        $candidate->setRawAttributes($original, true);
        $candidate->setRawAttributes(array_replace($original, $values));
        foreach (array_keys($values) as $key) {
            if (str_contains($key, '->') || $values[$key] instanceof \Illuminate\Contracts\Database\Query\Expression) {
                throw new LogicException('Response JSON patches must use the native value-preserving writer.');
            }
            if (in_array($key, SubmissionSemanticState::IDENTITY, true)
                && !($key === 'public_id' && ($original['public_id'] ?? null) === null
                    && is_string($values[$key]) && \Illuminate\Support\Str::isUuid($values[$key]))) {
                throw new LogicException('An existing response identity cannot be reassigned.');
            }
        }
        $current = SubmissionRevision::parse($original['submission_revision']);
        $changed = SubmissionSemanticState::changed($candidate) || $this->checkedModel->hasRelatedSubmissionChange();
        $next = $changed ? SubmissionRevision::next($current) : $current;
        if (SubmissionRevision::parse($values['submission_revision'] ?? $current) !== $next) {
            throw new LogicException('Material response changes must advance their revision exactly once.');
        }
        $affected = parent::update($values);
        if ($affected !== 1) {
            throw new SubmissionRevisionException('submission_revision_conflict', 412);
        }

        return $affected;
    }

    public function delete()
    {
        $this->assertChecked();

        $affected = parent::delete();
        if ($affected !== 1) {
            throw new SubmissionRevisionException('submission_revision_conflict', 412);
        }

        return $affected;
    }

    public function forceDelete()
    {
        $this->assertChecked();

        $affected = parent::forceDelete();
        if ($affected !== 1) {
            throw new SubmissionRevisionException('submission_revision_conflict', 412);
        }

        return $affected;
    }

    public function increment($column, $amount = 1, array $extra = [])
    {
        throw new LogicException('Response counters cannot bypass the revision boundary.');
    }

    public function decrement($column, $amount = 1, array $extra = [])
    {
        throw new LogicException('Response counters cannot bypass the revision boundary.');
    }

    public function incrementEach(array $columns, array $extra = [])
    {
        throw new LogicException('Response counters cannot bypass the revision boundary.');
    }

    public function decrementEach(array $columns, array $extra = [])
    {
        throw new LogicException('Response counters cannot bypass the revision boundary.');
    }

    public function upsert(array $values, $uniqueBy, $update = null)
    {
        throw new LogicException('Response upserts require the native matched-answer operation.');
    }

    private function assertChecked(): void
    {
        if ($this->checkedModel === null) {
            throw new LogicException('Responses must be persisted through a revision-checked model or native operation.');
        }
    }

    private function assertCreation(array $values): void
    {
        if ($this->creatingModel === null || $this->creatingModel->exists || $this->creatingModel->getKey() !== null
            || $values !== $this->creatingModel->getAttributes()
            || SubmissionRevision::parse($values['submission_revision'] ?? null) !== 1) {
            throw new LogicException('Response insertion requires native model creation.');
        }
        foreach ($values as $key => $value) {
            if (!is_string($key) || str_contains($key, '->')
                || $value instanceof \Illuminate\Contracts\Database\Query\Expression) {
                throw new LogicException('Response insertion requires native attribute values.');
            }
        }
    }
}
