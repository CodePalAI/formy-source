<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\PdfTemplate;

/**
 * Builds a standalone A4 HTML document from a PDF template's zones, stamping
 * each form answer at its mapped coordinates. The HTML is handed to the
 * existing Browsershot pipeline, so no extra PHP PDF dependency is needed.
 * RTL-aware so Hebrew answers render correctly.
 */
class PdfTemplateComposer
{
    public function renderHtml(PdfTemplate $template, Form $form, ?FormSubmission $submission = null): string
    {
        $data = $submission?->data ?? [];
        $isRtl = (bool) ($form->layout_rtl ?? true);
        $dir = $isRtl ? 'rtl' : 'ltr';

        $zones = '';
        foreach ($template->zones ?? [] as $zone) {
            // Rendering happens in a queued job, so a malformed zone does not
            // surface as an error -- it surfaces as a PDF that never arrives.
            // Skip the zone and still produce the rest of the document.
            if (!is_array($zone) || !is_string($zone['field_id'] ?? null)) {
                continue;
            }

            $value = $data[$zone['field_id']] ?? '';
            $value = is_array($value) ? implode(', ', array_map('strval', $value)) : (string) $value;
            $start = $isRtl ? 'right' : 'left';
            $zones .= sprintf(
                '<div style="position:absolute;%s:%smm;top:%smm;width:%smm;font-size:%spt;">%s</div>',
                $start,
                (float) ($zone['x'] ?? 0),
                (float) ($zone['y'] ?? 0),
                (float) ($zone['width'] ?? 60),
                (float) ($zone['font_size'] ?? 12),
                htmlspecialchars($value, ENT_QUOTES)
            );
        }

        return '<!DOCTYPE html><html dir="' . $dir . '"><head><meta charset="utf-8">'
            . '<style>@page{size:' . ($template->page_size ?? 'A4') . ';margin:0}'
            . 'body{margin:0;font-family:Rubik,Arial,sans-serif}.page{position:relative;width:210mm;height:297mm}</style>'
            . '</head><body><div class="page">' . $zones . '</div></body></html>';
    }
}
