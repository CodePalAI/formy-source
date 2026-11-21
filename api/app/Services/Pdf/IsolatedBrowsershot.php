<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use Spatie\Browsershot\Browsershot;

/**
 * Browsershot for documents built from customer-written text.
 *
 * - Chromium is driven by Formy's runner (resources/pdf/isolated-browser.cjs),
 *   which sets the document as page content and aborts every request except
 *   data:/blob: URLs and https images on the allowlist passed as the
 *   `allowedHosts` option. Fonts arrive embedded in the document.
 * - Node, and the Chromium it starts, get a minimal environment instead of
 *   the PHP worker's: only the search paths they need and a scratch HOME.
 */
class IsolatedBrowsershot extends Browsershot
{
    public function __construct(string $url = '', bool $deviceEmulate = false)
    {
        parent::__construct($url, $deviceEmulate);
        $this->setBinPath(resource_path('pdf/isolated-browser.cjs'));
    }

    /**
     * Requests the runner refused during the last call, as
     * [url, reason, type] entries.
     *
     * @return list<array{url: string, reason: string, type: string}>
     */
    public function refusedRequests(): array
    {
        return array_values(array_map(
            fn (array $entry) => ['url' => (string) ($entry['url'] ?? ''), 'reason' => (string) ($entry['reason'] ?? ''), 'type' => (string) ($entry['type'] ?? '')],
            array_filter($this->chromiumResult?->getFailedRequests() ?? [], fn ($entry) => is_array($entry) && ($entry['status'] ?? null) === 0),
        ));
    }

    protected function getFullCommand(array $command): array|string
    {
        if ($this->isWindows()) {
            return parent::getFullCommand($command);
        }

        $nodeBinary = $this->nodeBinary ?: 'node';
        $binPath = $this->binPath ?: dirname((new \ReflectionClass(Browsershot::class))->getFileName()).'/../bin/browser.cjs';

        // The search paths are resolved in the shell first, then `env -i`
        // starts node from an empty environment holding only them and a
        // scratch HOME. Chromium inherits node's environment.
        return 'PATH='.$this->includePath.'; '
            .$this->getNodePathCommand($nodeBinary).'; '
            .'export PATH NODE_PATH; '
            .'exec env -i HOME=/tmp PATH="$PATH" NODE_PATH="$NODE_PATH" '
            .$this->buildEnvVarsCommand().' '
            .escapeshellarg($nodeBinary).' '
            .escapeshellarg($binPath).' '
            .$this->getOptionsCommand(json_encode($command));
    }
}
