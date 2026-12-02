<?php

namespace App\Http\Controllers\Fireberry;

use App\Http\Controllers\Controller;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryTemplate;
use App\Models\Partners\PartnerConnection;
use App\Service\Fireberry\Templates\MappingResolver;
use App\Service\Fireberry\Templates\TemplatePresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Templates per object, their preview schema and mapping health; checking
 * a mapping against the organization's live field list; editing a mapping
 * (owners and editors only).
 */
class FireberryTemplatesController extends Controller
{
    public function __construct(private readonly TemplatePresenter $presenter, private readonly MappingResolver $resolver)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $connection = $this->connection($request);
        $object = $request->integer('object') ?: null;

        $templates = FireberryTemplate::query()->with('form')
            ->usableBy($connection)
            ->when($object !== null, fn ($q) => $q->where('object_type', $object))
            ->orderBy('object_type')->orderBy('position')->orderBy('id')
            ->get()
            ->filter(fn (FireberryTemplate $t) => $t->form !== null)
            ->map(fn (FireberryTemplate $t) => $this->presenter->present($t))
            ->values();

        return response()->json(['templates' => $templates])->header('Cache-Control', 'no-store');
    }

    /**
     * Resolve a template's mapping against the field list a component read
     * from Fireberry. Anyone may run it and see the result, so the health a
     * sender sees is never stale; only an owner or editor's check is kept,
     * because the field list comes from the browser and the kept mapping
     * decides what write-back sends.
     */
    public function check(Request $request, int $template): JsonResponse
    {
        $data = $request->validate([
            'metadata' => ['required', 'array', 'max:8'],
            'metadata.*' => ['array', 'max:600'],
            'metadata.*.*.name' => ['required', 'string', 'max:100'],
            'metadata.*.*.label' => ['nullable', 'string', 'max:255'],
            'metadata.*.*.type' => ['nullable', 'string', 'max:32'],
            'metadata.*.*.readonly' => ['nullable', 'boolean'],
            'metadata.*.*.options' => ['nullable', 'array', 'max:500'],
        ]);

        $model = $this->find($request, $template);
        $resolved = $this->resolver->resolve($model, $model->form, $data['metadata']);

        $model->forceFill([
            'mapping' => $resolved['mapping'],
            'mapping_health' => $resolved['health'],
            'mapping_issues' => $resolved['issues'],
            'metadata_fingerprint' => $resolved['fingerprint'],
            'checked_at' => now(),
        ]);

        /** @var FireberryIdentity $identity */
        $identity = $request->attributes->get('fireberry_identity');
        if (! $identity->canManage()) {
            return response()->json(['template' => $this->presenter->present($model), 'saved' => false]);
        }

        $model->save();

        return response()->json(['template' => $this->presenter->present($model->fresh('form')), 'saved' => true]);
    }

    public function update(Request $request, int $template): JsonResponse
    {
        $this->assertManager($request);
        $data = $request->validate([
            'enabled' => ['sometimes', 'boolean'],
            'position' => ['sometimes', 'integer', 'min:0', 'max:999'],
        ]);

        $model = $this->find($request, $template);
        $model->forceFill($data)->save();

        return response()->json(['template' => $this->presenter->present($model->fresh('form'))]);
    }

    /** Replace a mapping's entries (the mapping editor), then re-check it. */
    public function mapping(Request $request, int $template): JsonResponse
    {
        $this->assertManager($request);
        $data = $request->validate([
            'entries' => ['present', 'array', 'max:100'],
            'entries.*.field' => ['required', 'string', 'max:100'],
            'entries.*.target' => ['required', 'string', 'in:self,account'],
            'entries.*.fb_field' => ['required', 'string', 'max:100', 'regex:/^[A-Za-z0-9_]+$/'],
            'entries.*.fb_type' => ['nullable', 'string', 'max:32'],
            'entries.*.when_known' => ['required', 'string', 'in:hide,confirm,lock'],
            'entries.*.write_back' => ['required', 'string', 'in:fill_empty,never'],
            'entries.*.required' => ['sometimes', 'boolean'],
            'metadata' => ['nullable', 'array', 'max:8'],
        ]);

        $model = $this->find($request, $template);
        $existing = collect((array) ($model->mapping['entries'] ?? []))->keyBy('field');

        $entries = collect($data['entries'])->map(function (array $entry) use ($existing) {
            $previous = (array) ($existing->get($entry['field']) ?? []);

            return array_merge([
                'role' => $previous['role'] ?? null,
                'transform' => ($previous['fb_field'] ?? null) === $entry['fb_field'] ? ($previous['transform'] ?? null) : null,
            ], $entry, [
                'candidates' => [['name' => $entry['fb_field']]],
                'required' => (bool) ($entry['required'] ?? false),
            ]);
        })->values()->all();

        $model->forceFill(['mapping' => ['version' => 1, 'entries' => $entries], 'mapping_health' => FireberryTemplate::HEALTH_UNKNOWN])->save();

        if (is_array($data['metadata'] ?? null)) {
            $resolved = $this->resolver->resolve($model, $model->form, $data['metadata']);
            $model->forceFill([
                'mapping' => $resolved['mapping'],
                'mapping_health' => $resolved['health'],
                'mapping_issues' => $resolved['issues'],
                'metadata_fingerprint' => $resolved['fingerprint'],
                'checked_at' => now(),
            ])->save();
        }

        return response()->json(['template' => $this->presenter->present($model->fresh('form'))]);
    }

    private function find(Request $request, int $id): FireberryTemplate
    {
        $model = FireberryTemplate::query()->with('form')
            ->usableBy($this->connection($request))
            ->find($id);

        abort_if($model === null || $model->form === null, 404);

        return $model;
    }

    private function connection(Request $request): PartnerConnection
    {
        return $request->attributes->get('fireberry_connection');
    }

    private function assertManager(Request $request): void
    {
        /** @var FireberryIdentity $identity */
        $identity = $request->attributes->get('fireberry_identity');

        abort_unless($identity->canManage(), 403, trans('fireberry.errors.manage_only'));
    }
}
