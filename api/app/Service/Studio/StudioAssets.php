<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocumentVersion;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioTemplate;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Images a plan refers to by id (`studio_asset:new_logo`), resolved for one
 * workspace: its default template's logo, else the emblem its profile names
 * (the demo workspaces'). A workspace with neither has no new logo, and the
 * engine is never left to put in an emblem of its own: a logo change is then
 * not offered, and never sent.
 *
 * Also the two pictures a logo rule is shown with: the emblem it puts in,
 * and a crop of the emblem it takes out, from a document in the selection.
 */
class StudioAssets
{
    public const NEW_LOGO = 'studio_asset:new_logo';

    /** A quick template's header and footer, taken from a file as pictures. */
    public const HEADER_IMAGE = 'studio_asset:header_image';

    public const FOOTER_IMAGE = 'studio_asset:footer_image';

    public function __construct(
        private StudioStorage $storage,
        private DocsEngineClient $engine,
        private StudioProfile $profile,
    ) {
    }

    /**
     * @return array<string, array{b64: string, alt_he: string}>
     */
    public function forWorkspace(int $workspaceId): array
    {
        $template = $this->defaultTemplate($workspaceId);
        $path = $this->templateLogoPath($workspaceId);
        $own = $path === null ? $this->profile->logo($workspaceId) : null;

        try {
            $png = match (true) {
                $path !== null => $this->storage->get($path),
                $own !== null => (string) file_get_contents($own['path']),
                default => null,
            };
        } catch (Throwable $exception) {
            Log::warning('Studio logo asset unreadable', ['workspace_id' => $workspaceId, 'error' => $exception->getMessage()]);

            return [];
        }
        if (! is_string($png) || $png === '') {
            return [];
        }

        $alt = trim((string) ($template?->settings['logo_alt_he'] ?? ''))
            ?: trim((string) ($own['alt_he'] ?? ''))
            ?: (($name = trim((string) ($template?->settings['org_name'] ?? ''))) !== '' ? 'סמל ' . $name : trans('studio.plan.logo_alt', [], 'he'));

        return [self::NEW_LOGO => ['b64' => base64_encode($png), 'alt_he' => $alt]];
    }

    /**
     * The logo a form generated in this template wears: the template's own,
     * else - for a template made before kinds, such as a demo workspace's
     * seeded one - the emblem the workspace profile names. A Word, quick or
     * neutral template without a logo of its own has none.
     *
     * @return array<string, array{b64: string, alt_he: string}>
     */
    public function forTemplate(StudioTemplate $template): array
    {
        $settings = (array) ($template->settings ?? []);
        $path = $template->ownFile('logo_path');
        $own = null;
        if (! (is_string($path) && $this->storage->exists($path))) {
            $path = null;
            $own = $template->isLegacy() && $template->workspace_id !== null ? $this->profile->logo((int) $template->workspace_id) : null;
            if ($own === null) {
                return [];
            }
        }

        try {
            $png = $path !== null ? $this->storage->get($path) : (string) file_get_contents($own['path']);
        } catch (Throwable $exception) {
            Log::warning('Studio template logo unreadable', ['template_id' => $template->id, 'error' => $exception->getMessage()]);

            return [];
        }
        if ($png === '') {
            return [];
        }

        $alt = trim((string) ($settings['logo_alt_he'] ?? ''))
            ?: trim((string) ($own['alt_he'] ?? ''))
            ?: (($name = trim((string) ($settings['org_name'] ?? ''))) !== '' ? 'סמל ' . $name : trans('studio.plan.logo_alt', [], 'he'));

        return [self::NEW_LOGO => ['b64' => base64_encode($png), 'alt_he' => $alt]];
    }

    /** Whether the workspace has a new logo for a logo change to put in. */
    /**
     * A template's header and footer taken from a file, as the engine is
     * sent them: each picture with words for a screen reader (the
     * organisation's name when the template has one).
     *
     * @return array<string, array{b64: string, alt_he: string}>
     */
    public function imagesForTemplate(StudioTemplate $template): array
    {
        $settings = (array) ($template->settings ?? []);
        $name = trim((string) ($settings['org_name'] ?? ''));
        $images = [];
        foreach ([self::HEADER_IMAGE => 'header', self::FOOTER_IMAGE => 'footer'] as $asset => $kind) {
            $path = $template->ownFile($kind . '_image_path');
            if ($path === null || ! $this->storage->exists($path)) {
                continue;
            }
            try {
                $png = $this->storage->get($path);
            } catch (Throwable $exception) {
                Log::warning('Studio template image unreadable', ['template_id' => $template->id, 'kind' => $kind, 'error' => $exception->getMessage()]);

                continue;
            }
            if ($png === '') {
                continue;
            }
            $alt = $kind === 'header' && $name !== ''
                ? trans('studio.template.import.header_alt_named', ['name' => $name], 'he')
                : trans('studio.template.import.' . $kind . '_alt', [], 'he');
            $images[$asset] = ['b64' => base64_encode($png), 'alt_he' => $alt];
        }

        return $images;
    }

    public function hasNewLogo(int $workspaceId): bool
    {
        return $this->templateLogoPath($workspaceId) !== null || $this->profile->logo($workspaceId) !== null;
    }

    /**
     * A plan as the engine may be sent it: without a logo change when the
     * workspace has no new logo, so the engine never puts in one of its own.
     *
     * @param  array<string, mixed>  $plan  an executable plan
     * @param  array<string, mixed>  $assets  {@see forWorkspace()}
     * @return array<string, mixed>
     */
    public static function sendable(array $plan, array $assets): array
    {
        if (isset($assets[self::NEW_LOGO])) {
            return $plan;
        }
        $plan['rules'] = array_values(array_filter((array) ($plan['rules'] ?? []), static fn ($rule) => ($rule['type'] ?? null) !== 'replace_logo'));

        return $plan;
    }

    /** The emblem a logo rule puts in, to show it: the workspace template's, else its profile's. */
    public function newLogoPath(int $workspaceId): ?string
    {
        $path = $this->templateLogoPath($workspaceId);
        if ($path !== null) {
            return $path;
        }

        $own = $this->profile->logo($workspaceId);
        if ($own === null) {
            return null;
        }

        $stored = 'studio/assets/' . basename($own['path']);
        try {
            // Checked once a day rather than on every plan shown.
            Cache::remember('studio:profile-logo:' . $this->storage->diskName() . ':' . $stored, now()->addDay(), function () use ($own, $stored) {
                if (! $this->storage->exists($stored)) {
                    $this->storage->put($stored, (string) file_get_contents($own['path']));
                }

                return true;
            });
        } catch (Throwable $exception) {
            Log::warning('Studio profile logo could not be stored', ['error' => $exception->getMessage()]);

            return null;
        }

        return $stored;
    }

    /**
     * Crop the old emblem out of a PDF in the run's selection and keep it
     * with the run. Null when no document has one or the engine cannot draw
     * it; the rule is then shown without a picture.
     */
    public function cropOldLogo(StudioRun $run, StudioScope $scope): ?string
    {
        $versions = StudioDocumentVersion::query()
            ->whereIn('id', $scope->documents($run)->where('has_old_logo', true)->where('format', 'pdf')->select('current_version_id'))
            ->limit(20)
            ->get();

        foreach ($versions as $version) {
            $logo = self::oldLogo($version);
            if ($logo === null) {
                continue;
            }

            [$x0, $y0, $x1, $y1] = $logo['bbox'];

            try {
                $answer = $this->engine->render(EngineFile::fromVersion($version), [$logo['page']], 200, [max(0.0, $x0 - 4), max(0.0, $y0 - 4), $x1 + 4, $y1 + 4]);
            } catch (DocsEngineException $exception) {
                Log::info('Studio old logo crop failed', ['run_id' => $run->id, 'error' => $exception->errorCode]);

                return null;
            }

            $png = base64_decode((string) ($answer['pages'][0]['png_b64'] ?? ''), true);
            if (! is_string($png) || $png === '') {
                return null;
            }

            $path = $this->storage->runAssetPath($run, 'old_logo.png');
            $this->storage->put($path, $png);

            return $path;
        }

        return null;
    }

    /**
     * The first old emblem the inspection found on a version, if any.
     *
     * @return array{page: int, bbox: array{0: float, 1: float, 2: float, 3: float}}|null
     */
    public static function oldLogo(StudioDocumentVersion $version): ?array
    {
        foreach ((array) (($version->meta ?? [])['logos'] ?? []) as $logo) {
            $bbox = is_array($logo) ? array_values((array) ($logo['bbox'] ?? [])) : [];

            if (($logo['kind'] ?? null) === 'old' && count($bbox) === 4 && is_numeric($logo['page'] ?? null)
                && $bbox[2] > $bbox[0] && $bbox[3] > $bbox[1]) {
                return ['page' => max(1, (int) $logo['page']), 'bbox' => array_map('floatval', $bbox)];
            }
        }

        return null;
    }

    private function templateLogoPath(int $workspaceId): ?string
    {
        $path = $this->defaultTemplate($workspaceId)?->ownFile('logo_path');

        return $path !== null && $this->storage->exists($path) ? $path : null;
    }

    private function defaultTemplate(int $workspaceId): ?StudioTemplate
    {
        return StudioTemplate::forWorkspace($workspaceId)->where('is_default', true)->first();
    }
}
