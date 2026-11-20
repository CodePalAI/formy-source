<?php

namespace App\Http\Requests\Audit;

use App\Http\Controllers\Audit\AuditTrackController;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Validation for the public tracking beacon.
 *
 * Every rule here exists because the payload is unauthenticated input that
 * lands in a table operators read and filter. The lengths are not politeness —
 * they are the difference between a bounded row and a caller deciding how much
 * of our database they would like to use.
 */
class TrackAuditEventRequest extends FormRequest
{
    /** Public by design; see {@see AuditTrackController}. */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // A fixed list, never free text. Without this the endpoint is an
            // open write into the audit log with an arbitrary action name.
            'event' => ['required', 'string', 'in:' . implode(',', array_keys(AuditTrackController::ALLOWED_EVENTS))],
            'url' => ['required', 'string', 'max:2048'],
            'path' => ['nullable', 'string', 'max:512'],
            'title' => ['nullable', 'string', 'max:255'],
            'referrer' => ['nullable', 'string', 'max:2048'],
            'search' => ['nullable', 'string', 'max:255'],
            // No `target_type`. The kind of record an event may point at is
            // fixed per event on the server, because this payload is
            // unauthenticated: a caller-chosen target lets a stranger file a
            // row that the console then resolves into a real name and email,
            // making it read as though it were about an account they merely
            // named. Accepting the key here — even harmlessly — would advertise
            // a field that does nothing and invite it back into the flow.
            'target_id' => ['nullable', 'string', 'max:64'],
            'duration_ms' => ['nullable', 'integer', 'min:0', 'max:86400000'],
            'viewport' => ['nullable', 'string', 'max:32'],
            'locale' => ['nullable', 'string', 'max:12'],
            // `navigator.sendBeacon` cannot set headers, and the beacon is the
            // only delivery method that survives the page unloading — which is
            // exactly when the last event of a session is sent. So the visitor
            // id has to travel in the body. It is only ever used to group rows;
            // the actor is still resolved from the token, never from this.
            'visitor_id' => ['nullable', 'string', 'regex:/^[A-Za-z0-9_-]{8,64}$/'],
            // A small, shallow bag for event-specific detail (which plan was
            // selected, which file was downloaded). Capped hard: `meta` is
            // free-form by design and this is the one caller nobody vouches for.
            'properties' => ['nullable', 'array', 'max:12'],
            'properties.*' => ['nullable', 'string', 'max:255'],
        ];
    }

    /**
     * `validated('key')` is called for optional fields the client may simply
     * not send, and on a missing key it returns the whole payload rather than
     * null — a footgun that would put the entire request body into `meta`.
     * Defaulting every optional field closes it.
     *
     * @return array<string, mixed>
     */
    public function validated($key = null, $default = null)
    {
        $data = parent::validated() + [
            'path' => null,
            'title' => null,
            'referrer' => null,
            'search' => null,
            'target_id' => null,
            'duration_ms' => null,
            'viewport' => null,
            'locale' => null,
            'visitor_id' => null,
            'properties' => null,
        ];

        if ($key === null) {
            return $data;
        }

        return $data[$key] ?? $default;
    }
}
