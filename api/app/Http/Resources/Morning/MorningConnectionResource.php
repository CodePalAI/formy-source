<?php

namespace App\Http\Resources\Morning;

use Illuminate\Http\Resources\Json\JsonResource;

/**
 * The only shape a Morning connection is allowed to take on the wire.
 *
 * Explicitly allow-listed rather than derived from the model, so adding a
 * column later cannot silently start exposing it. The key id and secret never
 * appear; owners recognise a connection by its name and the Morning email
 * that approved it. Morning's masked user id is not exposed either: nothing
 * on screen needs it.
 */
class MorningConnectionResource extends JsonResource
{
    public function toArray($request): array
    {
        return [
            'id' => $this->id,
            'workspace_id' => $this->workspace_id,
            'name' => $this->name,
            'environment' => $this->environment,
            'auth_mode' => $this->auth_mode,
            'morning_email' => $this->morning_email,
            // A second key delivered by the same approval (possibly a second
            // business). Attached to no form until the owner picks it.
            'is_additional_key' => $this->isAdditionalKey(),
            // Set by the controller where it is known; null means "not counted".
            'forms_count' => $this->getAttribute('forms_count'),
            // Forms in the trash still pointing here: a restore brings them
            // back on this connection, so they count for moves and removals.
            'trashed_forms_count' => $this->getAttribute('trashed_forms_count'),
            'credential_fingerprint' => $this->credential_fingerprint,
            'credential_version' => $this->credential_version,
            'status' => $this->status,
            'business' => $this->business,
            'last_verified_at' => $this->last_verified_at,
            'last_error_at' => $this->last_error_at,
            'last_error_code' => $this->last_error_code,
            // Provider messages are shown to admins so they can fix a bad
            // key; they are sanitized at the point they are stored.
            'last_error_message' => $this->last_error_message,
            'is_usable' => $this->isUsable(),
            'created_at' => $this->created_at,
            'updated_at' => $this->updated_at,
        ];
    }
}
