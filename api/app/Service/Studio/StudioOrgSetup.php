<?php

namespace App\Service\Studio;

use App\Jobs\Studio\AnalyzeStudioTemplate;
use App\Models\Studio\StudioTemplate;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;

/**
 * One organisation's studio set up the same way in each of its workspaces:
 * its profile (examples, protected phrases, names counted, emblem) and its
 * house template, copied from the workspace where they were made.
 *
 * A template copy shares the source's Word file, analysis and thumbnail, as
 * a duplicate does (they are never written to again); the pictures a quick
 * template names are copied into the target's own assets, so its admins can
 * keep editing it there. Copying again updates the copy of the same name
 * instead of adding another.
 */
class StudioOrgSetup
{
    public const COPY_CREATED = 'created';
    public const COPY_UPDATED = 'updated';
    public const COPY_SOURCE = 'source';
    public const COPY_FULL = 'full';

    public function __construct(
        private StudioProfile $profiles,
        private StudioStorage $storage,
    ) {
    }

    /**
     * The source's whole profile, as it is, in each target: a key it does
     * not set is cleared there too.
     *
     * @param  iterable<Workspace>  $targets
     * @return list<int> the workspaces whose profile changed
     */
    public function applyProfile(Workspace $source, iterable $targets, ?User $actor): array
    {
        $profile = $this->profiles->get($source);
        $changes = [];
        foreach (StudioProfile::KEYS as $key) {
            $changes[$key] = $profile[$key] ?? null;
        }

        $changed = [];
        foreach ($targets as $target) {
            if ((int) $target->id === (int) $source->id) {
                continue;
            }
            $before = $this->profiles->get($target);
            $after = $this->profiles->put($target, $changes);
            $fields = array_values(array_filter(StudioProfile::KEYS, static fn (string $key) => ($before[$key] ?? null) !== ($after[$key] ?? null)));
            if ($fields === []) {
                continue;
            }
            StudioAudit::record(StudioAudit::PROFILE_UPDATED, (int) $target->id, $actor, null, [
                'fields' => $fields,
                'source_workspace_id' => (int) $source->id,
            ]);
            $changed[] = (int) $target->id;
        }

        return $changed;
    }

    /**
     * The template in each target, the default there when asked (or when
     * the target has no default yet).
     *
     * @param  iterable<Workspace>  $targets
     * @return array<int, string> each workspace's outcome, by its id
     */
    public function copyTemplate(StudioTemplate $template, iterable $targets, bool $makeDefault, ?User $actor): array
    {
        $outcomes = [];
        foreach ($targets as $target) {
            $outcomes[(int) $target->id] = (int) $target->id === (int) $template->workspace_id
                ? $this->keepSource($template, $makeDefault)
                : $this->copyInto($template, $target, $makeDefault, $actor);
        }

        return $outcomes;
    }

    private function keepSource(StudioTemplate $template, bool $makeDefault): string
    {
        if ($makeDefault && ! $template->is_default) {
            DB::transaction(function () use ($template) {
                StudioTemplate::forWorkspace($template->workspace_id)->whereKeyNot($template->id)->update(['is_default' => false]);
                $template->forceFill(['is_default' => true])->save();
            });
        }

        return self::COPY_SOURCE;
    }

    private function copyInto(StudioTemplate $template, Workspace $target, bool $makeDefault, ?User $actor): string
    {
        $settings = $this->settingsFor($template, (int) $target->id);

        $result = DB::transaction(function () use ($template, $target, $makeDefault, $actor, $settings) {
            $others = StudioTemplate::forWorkspace($target->id)->lockForUpdate()->get();
            $existing = $others->first(fn (StudioTemplate $other) => $other->name === $template->name);
            if ($existing === null && $others->count() >= StudioTemplates::MAX_TEMPLATES) {
                return [self::COPY_FULL, null];
            }

            $copy = $existing ?? new StudioTemplate(['workspace_id' => $target->id, 'created_by' => $actor?->id, 'is_default' => false]);
            $copy->forceFill(self::columnsOf($template, $settings));

            $hasDefault = $others->contains(fn (StudioTemplate $other) => $other->is_default && $other->id !== $copy->id);
            if ($makeDefault || ! $hasDefault) {
                if ($copy->exists) {
                    StudioTemplate::forWorkspace($target->id)->whereKeyNot($copy->id)->update(['is_default' => false]);
                } else {
                    StudioTemplate::forWorkspace($target->id)->update(['is_default' => false]);
                }
                $copy->is_default = true;
            }
            $copy->save();

            return [$existing === null ? self::COPY_CREATED : self::COPY_UPDATED, $copy];
        });

        [$outcome, $copy] = $result;
        if ($copy instanceof StudioTemplate) {
            $copy = $this->ownFiles($copy, (int) $template->workspace_id);
            // A copy made while the original is still being read is read on its own.
            if ($copy->isWord() && $copy->statusName() === StudioTemplate::STATUS_ANALYZING && $copy->source_path !== null) {
                AnalyzeStudioTemplate::dispatch($copy->id, (string) $copy->source_path);
            }
            StudioAudit::record(StudioAudit::TEMPLATE_SAVED, (int) $target->id, $actor, $copy, [
                'template_id' => $copy->id,
                'kind' => $copy->kindName(),
                'change' => 'copied',
                'source_workspace_id' => (int) $template->workspace_id,
            ]);
        }

        return $outcome;
    }

    /**
     * A template as it is, in another workspace that has none of it yet (a
     * library cloned for a demo): every column of it, its pictures copied
     * into that workspace's own assets, the default as it was.
     */
    public function replicate(StudioTemplate $template, Workspace $target): StudioTemplate
    {
        return $this->ownFiles(StudioTemplate::query()->create(['workspace_id' => $target->id, 'is_default' => (bool) $template->is_default]
            + self::columnsOf($template, $this->settingsFor($template, (int) $target->id))), (int) $template->workspace_id);
    }

    /**
     * A copy's files made its own: each file the template names - its
     * source, its Word file, its thumbnail and the pages of its reading
     * (`analysis.pages[*].path`), nothing else - that is the workspace's it
     * was copied from is copied under the copy's own folder,
     * studio/{its workspace}/templates/{its id}/copied/, and named there, so
     * the copy shows, previews and sends only its workspace's files and
     * outlives the workspace it came from. A file that is not there keeps
     * its name, as before. Never a string its reading only quotes (a part's
     * `excerpt` is the template's own text, which anyone who wrote it chose)
     * nor any other workspace's file: a template that quoted
     * "studio/{another}/…/v1/x.pdf" got that file copied into the copy's
     * folder (the API review, October 23).
     */
    private function ownFiles(StudioTemplate $copy, int $from): StudioTemplate
    {
        $own = 'studio/' . $copy->workspace_id . '/';
        $moved = [];
        $rekey = function (mixed $value) use (&$moved, $copy, $own, $from): mixed {
            if (! is_string($value) || str_starts_with($value, $own) || StudioTemplate::ownPath($value, $from) === null || ! StudioStorage::isStudioKey($value)) {
                return $value;
            }
            if (! array_key_exists($value, $moved)) {
                $to = sprintf('studio/%d/templates/%s/copied/%s/%s', $copy->workspace_id, $copy->id, substr(md5($value), 0, 12), basename($value));
                $moved[$value] = $this->storage->exists($value) && ($this->storage->exists($to) || $this->storage->copy($value, $to)) ? $to : $value;
            }

            return $moved[$value];
        };

        $analysis = $copy->analysis;
        if (is_array($analysis) && is_array($analysis['pages'] ?? null)) {
            foreach ($analysis['pages'] as $index => $page) {
                if (is_array($page) && array_key_exists('path', $page)) {
                    $analysis['pages'][$index]['path'] = $rekey($page['path']);
                }
            }
        }

        $copy->forceFill([
            'source_path' => $rekey($copy->source_path),
            'base_docx_path' => $rekey($copy->base_docx_path),
            'thumbnail_path' => $rekey($copy->thumbnail_path),
            'analysis' => $analysis,
        ])->save();

        return $copy;
    }

    /**
     * What a copy of a template takes of it: all of it but its workspace,
     * who made it and whether it is the default.
     *
     * @param  array<string, mixed>  $settings  its settings as copied
     * @return array<string, mixed>
     */
    private static function columnsOf(StudioTemplate $template, array $settings): array
    {
        return [
            'name' => $template->name,
            'kind' => $template->kind,
            'status' => $template->status,
            'source_path' => $template->source_path,
            'source_format' => $template->source_format,
            'base_docx_path' => $template->base_docx_path,
            'analysis' => $template->analysis,
            'content_region' => $template->content_region,
            'error' => $template->error,
            'thumbnail_path' => $template->thumbnail_path,
            'settings' => $settings,
        ];
    }

    /**
     * The template's settings, its pictures copied into the target's own
     * assets under the same ids (a logo given the template API from before
     * kinds, kept as the template's own file, becomes an asset of an id of
     * its own path); a picture that is not the template's own is not copied.
     *
     * @return array<string, mixed>
     */
    private function settingsFor(StudioTemplate $template, int $workspaceId): array
    {
        $settings = (array) ($template->settings ?? []);
        foreach (StudioTemplate::QUICK_IMAGES as $key) {
            $path = $template->ownFile($key);
            unset($settings[$key]);
            $extension = strtolower((string) pathinfo((string) $path, PATHINFO_EXTENSION));
            $extension = $extension === 'jpeg' ? 'jpg' : $extension;
            if ($path === null || ! in_array($extension, ['png', 'jpg'], true)) {
                continue;
            }
            $id = StudioTemplates::assetId($path) ?? \Ramsey\Uuid\Uuid::uuid5(\Ramsey\Uuid\Uuid::NAMESPACE_URL, $path)->toString();
            $copy = StudioTemplates::assetFile($workspaceId, $id, $extension);
            if ($copy !== $path && ! $this->storage->exists($copy)) {
                if (! $this->storage->exists($path)) {
                    continue;
                }
                $this->storage->put($copy, $this->storage->get($path));
            }
            $settings[$key] = $copy;
        }

        return $settings;
    }
}
