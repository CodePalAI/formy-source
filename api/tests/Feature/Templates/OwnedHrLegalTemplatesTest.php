<?php

use App\Http\Resources\FormResource;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Http;
use Stevebauman\Purify\Facades\Purify;

/*
 * P08 (docs/seo/decision-log/2026-11-21-helpful-content-owned-templates-p08.md):
 * four templates the helpful content audit asked to rewrite are owned files
 * with replaced "formy_db". The API serves each file over its row, its HTML
 * keeps to the reviewed surface, and a form created from it saves.
 */

const P08_OWNED_SLUGS = [
    'pest-control-log-form-template',
    'joint-account-opening-form-template',
    'job-application-form-template',
    'hr-policy-acknowledgment-form-template',
];

beforeEach(function () {
    config(['opnform.show_official_templates' => false]);
    Http::preventStrayRequests();
});

it('reads each P08 template as an owned file that replaced its row', function () {
    $files = app(TemplateContentFiles::class);
    foreach (P08_OWNED_SLUGS as $slug) {
        expect($files->isOwned($slug))->toBeTrue("{$slug} is not a valid owned file")
            ->and($files->ownedRecord($slug)['provenance'])->toBe([
                'origin' => 'formy', 'replaced' => 'formy_db', 'revamped_at' => '2026-11-21',
            ]);
    }
});

it('keeps the P08 descriptions and answers to the reviewed HTML surface', function () {
    $files = app(TemplateContentFiles::class);
    $elements = explode(' ', 'h2 h3 p ul ol li strong em b i br a');
    $walk = function ($node) use (&$walk, $elements) {
        if ($node instanceof DOMComment) {
            throw new RuntimeException('comment');
        }
        if ($node instanceof DOMElement) {
            if (! in_array($node->tagName, $elements, true)) {
                throw new RuntimeException('element '.$node->tagName);
            }
            foreach ($node->attributes as $attr) {
                if (! in_array($attr->name, $node->tagName === 'a' ? ['href'] : ['id'], true)) {
                    throw new RuntimeException('attribute '.$attr->name);
                }
                if ($attr->name === 'href') {
                    $url = trim(html_entity_decode($attr->value, ENT_QUOTES | ENT_HTML5));
                    if (str_contains($url, '\\') || ! preg_match('~^(?:/(?!/)|https://)~', $url)) {
                        throw new RuntimeException('url '.$url);
                    }
                }
            }
        }
        foreach ($node->childNodes as $child) {
            $walk($child);
        }
    };

    foreach (P08_OWNED_SLUGS as $slug) {
        $record = $files->ownedRecord($slug);
        foreach ($record['questions'] as $question) {
            expect(array_keys($question))->toBe(['question', 'answer'])
                ->and(trim(strip_tags($question['question'])))->toBe($question['question'])
                ->and(Purify::clean($question['answer']))->toBe($question['answer']);
        }
        $parser = new Masterminds\HTML5();
        $fragment = $parser->loadHTMLFragment($record['description']);
        expect($parser->getErrors())->toBe([]);
        $walk($fragment);
        expect(preg_match('/<(?:script|style|iframe|object|embed|svg|math|form|h1)\b|<!--/i', $record['description']))->toBe(0);

        // A field may not take the id of an anchor on its page.
        preg_match_all('/\sid="([^"]+)"/', $record['description'], $anchors);
        $ids = array_column($record['structure']['properties'], 'id');
        expect(array_values(array_intersect($ids, $anchors[1])))->toBe([], $slug)
            ->and(array_unique($ids))->toHaveCount(count($ids));
    }
});

it('saves a form created from each P08 template', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $files = app(TemplateContentFiles::class);

    foreach (P08_OWNED_SLUGS as $slug) {
        $structure = $files->ownedRecord($slug)['structure'];
        $skeleton = (new FormResource($this->makeForm($user, $workspace)))->toArray(request());
        $payload = array_merge($skeleton, $structure, ['workspace_id' => $workspace->id]);

        $this->postJson(route('open.forms.store'), $payload)->assertSuccessful();
    }
});
