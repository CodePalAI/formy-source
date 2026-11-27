<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admission;

use App\Models\Forms\Form;
use App\Service\Forms\FormBrand;
use App\Service\Storage\StorageFileNameParser;
use Illuminate\Support\Str;

/**
 * Media a signer sees but the evidence keeps only as a URL. A file uploaded
 * through Formy's asset route is stored under a name carrying a server-made
 * UUID and is never overwritten, so its URL keeps naming the bytes the signer
 * saw. Anything else (a YouTube video, a picture on another site) can change
 * after signing, which is why protected forms may not use it.
 */
final class ExternalMedia
{
    private const MEDIA_TAG = '/<(?:img|picture|video|audio|source|track|iframe|embed|object|image)\b[^>]*>/i';

    private const MEDIA_ATTRIBUTE = '/\b(src|srcset|poster|data|href|xlink:href)\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s"\'>]+))/i';

    private const PROBE = 'formy-asset-probe';

    /** @return list<string> */
    public function urls(Form $form): array
    {
        // What the signer sees and the PDF prints: the form wearing its
        // workspace brand, its page background and its letterhead.
        $shown = FormBrand::isFrozen($form) ? $form : FormBrand::branded($form);
        $background = FormBrand::normalizePageBackground(((array) ($shown->settings ?? []))['page_background'] ?? null);
        $letterhead = FormBrand::normalizeLetterhead(((array) ($shown->pdf_settings ?? []))['letterhead'] ?? null);
        $candidates = [
            $shown->cover_picture,
            $shown->logo_picture,
            $background['image'] ?? null,
            $background['image_small'] ?? null,
            $letterhead['image'] ?? null,
        ];
        $html = [$form->description];
        foreach ((array) $form->properties as $field) {
            if (! is_array($field)) {
                continue;
            }
            foreach (['image_block', 'video_block', 'audio_block'] as $key) {
                $candidates[] = $field[$key] ?? null;
            }
            if (is_array($field['image'] ?? null)) {
                $candidates[] = $field['image']['url'] ?? null;
            }
            $choices = $field[(string) ($field['type'] ?? '')] ?? null;
            if (is_array($choices) && is_array($choices['options'] ?? null)) {
                foreach ($choices['options'] as $option) {
                    $candidates[] = is_array($option) ? ($option['image'] ?? null) : null;
                }
            }
            // nf-code content runs only where the custom-code rule already refuses the form.
            if (($field['type'] ?? null) === 'nf-text') {
                $html[] = $field['content'] ?? null;
            }
            $html[] = $field['help'] ?? null;
        }
        foreach ($html as $text) {
            if (is_string($text)) {
                array_push($candidates, ...$this->embeddedUrls($text));
            }
        }

        $external = [];
        foreach ($candidates as $url) {
            $url = is_string($url) ? trim($url) : '';
            if ($url !== '' && ! $this->isFormyAsset($url)) {
                $external[] = $url;
            }
        }

        return array_values(array_unique($external));
    }

    public function isFormyAsset(string $url): bool
    {
        $prefix = Str::beforeLast(route('forms.assets.show', ['assetFileName' => self::PROBE]), self::PROBE);
        if ($prefix === '' || ! str_starts_with($url, $prefix)) {
            return false;
        }
        $name = substr($url, strlen($prefix));

        return $name !== ''
            && strpbrk($name, '/?#\\') === false
            && StorageFileNameParser::parse(rawurldecode($name))->uuid !== null;
    }

    /** @return list<string> */
    private function embeddedUrls(string $html): array
    {
        $urls = [];
        preg_match_all(self::MEDIA_TAG, $html, $tags);
        foreach ($tags[0] as $tag) {
            preg_match_all(self::MEDIA_ATTRIBUTE, $tag, $attributes, PREG_SET_ORDER);
            foreach ($attributes as $attribute) {
                $value = html_entity_decode(($attribute[2] ?? '') . ($attribute[3] ?? '') . ($attribute[4] ?? ''), ENT_QUOTES | ENT_HTML5);
                if (strtolower($attribute[1]) === 'srcset') {
                    foreach (explode(',', $value) as $candidate) {
                        $urls[] = (string) strtok(trim($candidate), " \t\n");
                    }
                } else {
                    $urls[] = $value;
                }
            }
        }

        return $urls;
    }
}
