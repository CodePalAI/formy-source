<?php

namespace App\Models\Mcp;

use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

abstract class McpImmutableRecord extends Model
{
    public $incrementing = false;

    protected $keyType = 'string';

    protected $guarded = ['*'];

    protected $visible = ['id', 'state', 'created_at', 'updated_at'];

    /** @return list<string> */
    abstract protected function immutableColumns(): array;

    protected function performUpdate(Builder $query)
    {
        if ($this->isDirty($this->immutableColumns())) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        foreach (['request_ciphertext', 'proposal_ciphertext', 'credential_ciphertext', 'payload_ciphertext', 'result_ciphertext', 'handoff_ciphertext'] as $column) {
            if ($this->isDirty($column) && $this->getOriginal($column) !== null && $this->{$column} !== null) {
                throw new OperationException(OperationFailure::InvalidState);
            }
        }

        return parent::performUpdate($query);
    }
}
