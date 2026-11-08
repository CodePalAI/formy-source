<?php

namespace App\Http\Controllers\Content;

use App\Models\Template;
use App\Service\Templates\TemplateContentFiles;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use App\Http\Controllers\Controller;

class SitemapController extends Controller
{
    public function index(Request $request)
    {
        return [
            ...$this->getTemplatesUrls(),
        ];
    }

    private function getTemplatesUrls()
    {
        $files = app(TemplateContentFiles::class);
        $urls = [];
        Template::where('publicly_listed', true)->chunk(100, function ($templates) use (&$urls, $files) {
            foreach ($templates as $template) {
                // Formy: an owned template is listed and dated by its file, below.
                if ($files->isOwned($template->slug)) {
                    continue;
                }
                $lastmodSource = $template->updated_at ?? $template->created_at;
                $entry = [
                    'loc' => '/templates/' . $template->slug,
                ];
                // Unknown source dates must not become a new modification on every crawl.
                if ($lastmodSource !== null) {
                    $entry['lastmod'] = $lastmodSource->toIso8601String();
                }
                $urls[] = $entry;
            }
        });
        foreach ($files->ownedSlugs() as $slug) {
            $record = $files->ownedRecord($slug);
            if ($record['publicly_listed'] === true) {
                $urls[] = [
                    'loc' => '/templates/' . $slug,
                    'lastmod' => CarbonImmutable::parse($record['provenance']['revamped_at'], 'Asia/Jerusalem')
                        ->startOfDay()->utc()->toIso8601String(),
                ];
            }
        }

        return $urls;
    }
}
