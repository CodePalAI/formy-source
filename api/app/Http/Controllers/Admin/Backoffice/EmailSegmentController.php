<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Models\Email\EmailSegment;
use App\Service\Email\EmailAudienceResolver;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Saved audiences.
 *
 * Small on purpose. A segment is a name and a filter; everything interesting
 * about it — who is in it, how big it is — is computed by the resolver, which
 * is the same code the send path uses. A segment that previews as 400 people
 * sends to those 400 people, because there is only one implementation.
 *
 * Sizes are cached because resolving a large audience is expensive enough that
 * the list screen should not do it per row, and stamped with the time they
 * were taken so nobody reads a week-old number as current.
 */
class EmailSegmentController extends Controller
{
    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request)
    {
        $request->validate([
            'q' => 'nullable|string|max:255',
            'per_page' => 'nullable|integer|min:1|max:100',
        ]);

        $query = EmailSegment::query()
            ->with('creator:id,name,email')
            ->withCount('broadcasts')
            ->orderBy('name')
            ->orderBy('id');

        if ($term = trim((string) $request->input('q'))) {
            $query->where(function ($q) use ($term) {
                $q->where('name', 'like', '%'.$term.'%')
                    ->orWhere('key', 'like', '%'.$term.'%');
            });
        }

        return response()->json(
            $query->paginate((int) $request->input('per_page', 25))->withQueryString()
        );
    }

    public function show(string $uuid, EmailAudienceResolver $audience)
    {
        $segment = EmailSegment::query()
            ->with('creator:id,name,email')
            ->where('uuid', $uuid)
            ->firstOrFail();

        return response()->json([
            'segment' => $segment,
            'count' => $audience->count((array) $segment->filter),
            'sample' => $audience->sample((array) $segment->filter, 10),
        ]);
    }

    public function store(Request $request, EmailAudienceResolver $audience)
    {
        $data = $this->validatePayload($request, $audience);

        $segment = EmailSegment::create($data + [
            'created_by' => $request->user()->id,
            'is_system' => false,
        ]);

        return response()->json($this->withSize($segment, $audience), 201);
    }

    public function update(Request $request, string $uuid, EmailAudienceResolver $audience)
    {
        $segment = EmailSegment::query()->where('uuid', $uuid)->firstOrFail();

        $data = $this->validatePayload($request, $audience, $segment);

        if ($segment->is_system) {
            // The key is what the importer matches on. Renaming it would make
            // the next import create a second copy rather than update this one.
            unset($data['key']);
        }

        $segment->update($data);

        return response()->json($this->withSize($segment->fresh(), $audience));
    }

    public function destroy(string $uuid)
    {
        DB::transaction(function () use ($uuid) {
            // Serializes with selection of this segment and the FK's key-share
            // lock, so a new reference cannot slip between the check and delete.
            $segment = EmailSegment::query()->where('uuid', $uuid)->lockForUpdate()->firstOrFail();

            if ($segment->is_system) {
                throw ValidationException::withMessages([
                    'segment' => __('Built-in segments cannot be deleted.'),
                ]);
            }

            if ($segment->broadcasts()->whereNull('audience_locked_at')->exists()) {
                throw ValidationException::withMessages([
                    'segment' => __('This segment is used by a broadcast whose audience has not been locked. Change or delete that broadcast first.'),
                ]);
            }

            $segment->delete();
        });

        return response()->json(['deleted' => true]);
    }

    private function withSize(EmailSegment $segment, EmailAudienceResolver $audience): EmailSegment
    {
        $segment->forceFill([
            'cached_size' => $audience->count((array) $segment->filter),
            'cached_size_at' => now(),
        ])->save();

        return $segment;
    }

    private function validatePayload(
        Request $request,
        EmailAudienceResolver $audience,
        ?EmailSegment $existing = null,
    ): array {
        $unique = 'unique:email_segments,key'.($existing ? ','.$existing->id : '');

        $data = $request->validate([
            'key' => 'required|string|max:100|regex:/^[a-z0-9._-]+$/|'.$unique,
            'name' => 'required|string|max:255',
            'description' => 'nullable|string|max:2000',
            'filter' => 'required|array',
        ]);

        $audience->validate($data['filter']);

        return [
            'key' => $data['key'],
            'name' => $data['name'],
            'description' => $data['description'] ?? null,
            'entity' => EmailAudienceResolver::ENTITY_USER,
            'filter' => $data['filter'],
        ];
    }
}
