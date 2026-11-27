@props(['emailAppearance' => [], 'preheader' => null])

@php
$appearance = is_array($emailAppearance) ? $emailAppearance : [];
$outerBackgroundColor = $appearance['outerBackgroundColor'] ?? null;
$innerBackgroundColor = $appearance['innerBackgroundColor'] ?? null;
$fontFamily = $appearance['fontFamily'] ?? null;
$fontColor = $appearance['fontColor'] ?? null;

$pageBackgroundStyle = $outerBackgroundColor ? 'background-color: ' . e($outerBackgroundColor) . ';' : '';
$wrapperStyle = $pageBackgroundStyle;
$bodyStyle = trim(($outerBackgroundColor ? 'background-color: ' . e($outerBackgroundColor) . '; ' : '') . 'border-top: 0; border-bottom: 0;');
$innerBodyStyle = $innerBackgroundColor
    ? 'background-color: ' . e($innerBackgroundColor) . '; border: 0; box-shadow: none;'
    : '';
$fontFamilyCss = $fontFamily ? 'font-family: \'' . e($fontFamily) . '\', sans-serif;' : '';
$fontColorCss = $fontColor ? 'color: ' . e($fontColor) . ';' : '';
$contentCellStyle = ($fontFamilyCss || $fontColorCss) ? $fontFamilyCss . ' ' . $fontColorCss : '';
$dividerColor = $innerBackgroundColor ?: ($outerBackgroundColor ?: 'transparent');
$locale = app()->getLocale();
$dir = in_array($locale, ['he', 'ar', 'fa', 'ur'], true) ? 'rtl' : 'ltr';
$textAlign = $dir === 'rtl' ? 'right' : 'left';
@endphp
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="{{ $locale }}" dir="{{ $dir }}">

<head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
    <meta name="color-scheme" content="light">
    <meta name="supported-color-schemes" content="light">
    @if($fontFamily && preg_match('/^[A-Za-z0-9\s\-]+$/', $fontFamily))
    <link href="https://fonts.googleapis.com/css2?family={{ str_replace(' ', '+', $fontFamily) }}:wght@400;600;700&display=swap" rel="stylesheet">
    @endif
    <style>
        @media only screen and (max-width: 640px) {

            .inner-body,
            .footer {
                width: 100% !important;
            }

            /* The card loses its float and meets the screen edges; a 16px
               gutter on a 360px phone costs more measure than the corner is
               worth. */
            .inner-body {
                border-left: 0 !important;
                border-radius: 0 !important;
                border-right: 0 !important;
            }

            .content-cell {
                padding: 28px 20px !important;
            }

            .header {
                padding: 24px 0 16px !important;
            }

            h1 {
                font-size: 20px !important;
            }
        }

        @media only screen and (max-width: 500px) {

            /* Full-bleed so the action is unmissable and cannot be mis-tapped
               against the text beside it. */
            .button-wrap {
                width: 100% !important;
            }

            .button {
                box-sizing: border-box !important;
                display: block !important;
                text-align: center !important;
                width: 100% !important;
            }
        }

        /* Outlook.com rewrites colors under its dark theme and prefixes the
           selectors it kept; restating the surfaces stops the card and the page
           from collapsing into one another. */
        [data-ogsc] .inner-body {
            background-color: #ffffff !important;
        }

        [data-ogsc] .panel-content {
            background-color: #f8fbff !important;
        }

        [data-ogsc] p,
        [data-ogsc] .panel-content p {
            color: #25252f !important;
        }

        [data-ogsc] h1,
        [data-ogsc] h2,
        [data-ogsc] h3 {
            color: #15151c !important;
        }

        [data-ogsc] .footer p,
        [data-ogsc] .footer a,
        [data-ogsc] .subcopy p {
            color: #68687c !important;
        }

        @if($fontFamily || $fontColor)
        .content-cell,
        .content-cell p,
        .content-cell div,
        .content-cell span,
        .content-cell li,
        .content-cell ul,
        .content-cell ol,
        .content-cell td,
        .content-cell th,
        .content-cell h1,
        .content-cell h2,
        .content-cell h3,
        .content-cell h4,
        .content-cell h5,
        .content-cell h6,
        .content-cell blockquote,
        .content-cell a {
            @if($fontFamily)
            font-family: '{{ e($fontFamily) }}', sans-serif !important;
            @endif
            @if($fontColor)
            color: {{ e($fontColor) }} !important;
            @endif
        }
        @endif

        @if($dividerColor !== 'transparent')
        .footer .content-cell,
        .subcopy td {
            border-color: {{ e($dividerColor) }} !important;
        }
        @endif

        .header,
        .footer,
        .subcopy {
            background-color: {{ e($outerBackgroundColor ?: 'transparent') }} !important;
        }
        @if($dir === 'rtl')
        .content-cell,
        .content-cell p,
        .content-cell ul,
        .content-cell ol,
        .content-cell blockquote,
        .content-cell h1,
        .content-cell h2,
        .content-cell h3 {
            direction: rtl !important;
            text-align: right !important;
        }

        /* The footer is centred in both directions; the blanket right-align
           above is meant for the message body only. */
        .footer .content-cell,
        .footer .content-cell p {
            text-align: center !important;
        }

        .content-cell code,
        .content-cell pre,
        .content-cell .ltr-content,
        .content-cell .ltr-content p {
            direction: ltr !important;
            text-align: left !important;
            unicode-bidi: plaintext !important;
        }

        /* A one-time code is centred in its own box. It is also `.ltr-content`,
           because its digits must not be reordered, and the left-align above is
           meant for the wrapped URL fallback rather than for a short value
           presented on its own. */
        .content-cell .panel-content-code,
        .content-cell .panel-content-code p {
            direction: ltr !important;
            text-align: center !important;
        }
        @endif
    </style>
</head>

<body @if($pageBackgroundStyle) style="{{ $pageBackgroundStyle }}" @endif>

    @if(filled($preheader))
    {{--
        The line an inbox shows after the subject. Hidden in the message and
        padded with zero-width joiners, because without the padding a client
        pulls in whatever text comes next — normally the greeting, which tells
        the reader nothing the subject had not already said.
    --}}
    <div style="display:none;font-size:1px;color:#ffffff;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">{{ $preheader }}{!! str_repeat('&#8199;&#65279;&#847; ', 30) !!}</div>
    @endif

    <table class="wrapper" width="100%" cellpadding="0" cellspacing="0" role="presentation" @if($wrapperStyle) style="{{ $wrapperStyle }}" @endif>
        <tr>
            <td align="center">
                <table class="content" width="100%" cellpadding="0" cellspacing="0" role="presentation">
                    {{ $header ?? '' }}

                    <!-- Email Body -->
                    <tr>
                        <td class="body" width="100%" cellpadding="0" cellspacing="0" @if($bodyStyle) style="{{ $bodyStyle }}" @endif>
                            <table class="inner-body" align="center" width="600" cellpadding="0" cellspacing="0" role="presentation" @if($innerBodyStyle) style="{{ $innerBodyStyle }}" @endif>
                                <!-- Body content -->
                                <tr>
                                    <td class="content-cell" dir="{{ $dir }}" align="{{ $textAlign }}" style="direction: {{ $dir }}; text-align: {{ $textAlign }}; @if($contentCellStyle) {{ $contentCellStyle }} @endif">
                                        {{ Illuminate\Mail\Markdown::parse($slot) }}

                                        {{ $subcopy ?? '' }}
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    {{ $footer ?? '' }}
                </table>
            </td>
        </tr>
    </table>
</body>

</html>
