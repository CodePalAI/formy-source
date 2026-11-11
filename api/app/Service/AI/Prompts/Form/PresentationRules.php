<?php

namespace App\Service\AI\Prompts\Form;

class PresentationRules
{
    public const MODE_CLASSIC = 'classic';
    public const MODE_FOCUSED = 'focused';

    /**
     * Input types every mode supports. Layout blocks are mode-specific because
     * focused mode renders one question per step and has nowhere to put most
     * of them.
     */
    private const INPUT_TYPES = [
        'text',
        'rich_text',
        'date',
        'url',
        'phone_number',
        'email',
        'checkbox',
        'select',
        'multi_select',
        'matrix',
        // Offered in both modes: a respondent adding line items one step at a
        // time is exactly the case focused mode is good at.
        'repeater',
        'number',
        'computed',
        'rating',
        'scale',
        'slider',
        'files',
        'signature',
        'barcode',
    ];

    public static function buildContext(array $params = []): array
    {
        $mode = $params['presentation_style'] ?? self::MODE_CLASSIC;

        // The single choke point where entitlements meet the advertised types.
        // Both generation prompts, the chat editor and the operation schemas
        // read their type list from here, so a block withheld on one plan is
        // withheld on all four rather than on whichever was remembered.
        $capabilities = GeneratedFormCapabilities::fromParams($params);
        $inputTypes = $capabilities->allowedFieldTypes(self::INPUT_TYPES);

        if ($mode === self::MODE_FOCUSED) {
            return [
                'mode' => self::MODE_FOCUSED,
                'allowedFieldTypes' => array_merge($inputTypes, ['nf-text']),
                'constraintsText' => implode("\n", [
                    'Focused mode (Typeform-like):',
                    '- Display one question per page/step, sequentially.',
                    '- Do not use widths (all inputs are full width).',
                    '- Do not use page breaks (nf-page-break).',
                    '- Do not include image (nf-image) or code (nf-code) blocks.',
                    '- Keep copy concise and engaging for each step.'
                ])
            ];
        }

        return [
            'mode' => self::MODE_CLASSIC,
            'allowedFieldTypes' => array_merge($inputTypes, [
                'nf-text',
                'nf-page-break',
                'nf-divider',
                'nf-image',
                'nf-video',
                'nf-audio',
                'nf-code',
            ]),
            'constraintsText' => 'Classic mode: one scrolling page with layout widths. Add page breaks (nf-page-break) only when the author asks for steps or pages, or the form is very long with clearly separate sections.'
        ];
    }
}
