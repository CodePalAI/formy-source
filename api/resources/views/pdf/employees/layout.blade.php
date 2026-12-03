{{--
    Shared frame for the onboarding PDFs: Rubik inlined, A4, Hebrew right to
    left, Formy's ink ramp and hairlines. Ready for print once the font and the
    inlined images have loaded (BrowsershotPdfDriver waits for the flag).
--}}
<!doctype html>
<html lang="he" dir="rtl">
<head>
    <meta charset="utf-8">
    <title>@yield('title', 'Formy')</title>
    <style>
        {!! $fontFace ?? '' !!}
        @page { size: A4; margin: @yield('page_margin', '15mm 14mm 18mm 14mm'); }
        :root {
            --ink: #25252f; --ink-muted: #68687c; --hairline: #ededf2; --stroke: #dbe5f1; --mist: #f8fbff;
            --blue: #2563eb; --blue-tint: #eef4ff;
            --done: oklch(52.7% 0.154 150.069); --done-surface: color-mix(in oklab, oklch(52.7% 0.154 150.069) 9%, white);
            --review-ink: oklch(41.4% 0.112 45.904); --review-surface: oklch(98.7% 0.022 95.277); --review-edge: oklch(92.4% 0.12 95.746);
            --danger: oklch(50.5% 0.213 27.518); --danger-surface: color-mix(in oklab, oklch(50.5% 0.213 27.518) 7%, white);
        }
        * { box-sizing: border-box; }
        html, body { margin: 0; padding: 0; }
        body { font-family: 'Rubik', 'Arial Hebrew', Arial, sans-serif; color: var(--ink); font-size: 10.5pt; line-height: 1.5;
               -webkit-print-color-adjust: exact; print-color-adjust: exact; font-variant-numeric: tabular-nums; }
        .ltr { direction: ltr; unicode-bidi: isolate; display: inline-block; }
        .muted { color: var(--ink-muted); }
        .brand { display: flex; align-items: center; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--hairline); margin-bottom: 18px; }
        .brand img { max-height: 34px; max-width: 120px; object-fit: contain; }
        .brand .org { font-weight: 600; font-size: 11pt; }
        .brand .kicker { margin-inline-start: auto; color: var(--ink-muted); font-size: 9pt; }
        h1 { font-size: 19pt; font-weight: 600; line-height: 1.2; margin: 0 0 4px; letter-spacing: -0.01em; }
        h2 { font-size: 11.5pt; font-weight: 600; margin: 22px 0 8px; }
        .lede { color: var(--ink-muted); margin: 0 0 16px; }
        .card { border: 1px solid var(--stroke); border-radius: 12px; padding: 12px 14px; background: #fff; break-inside: avoid; }
        table { width: 100%; border-collapse: collapse; }
        th { text-align: start; font-weight: 500; color: var(--ink-muted); font-size: 9pt; padding: 6px 8px; border-bottom: 1px solid var(--stroke); }
        td { text-align: start; vertical-align: top; padding: 8px; border-bottom: 1px solid var(--hairline); }
        tr { break-inside: avoid; }
        .mark { display: inline-flex; align-items: center; justify-content: center; min-width: 30px; height: 20px; padding: 0 5px;
                border-radius: 6px; font-size: 8.5pt; font-weight: 600; border: 1px solid var(--stroke); color: var(--ink-muted); background: #fff; }
        .mark.missing { border-style: dashed; }
        .mark.submitted { background: var(--blue-tint); border-color: #c7d8fb; color: var(--blue); }
        .mark.review { background: var(--review-surface); border-color: var(--review-edge); color: var(--review-ink); }
        .mark.approved { background: var(--done); border-color: var(--done); color: #fff; }
        .mark.rejected { background: var(--danger-surface); border-color: var(--danger); color: var(--danger); }
        .state { display: inline-flex; align-items: center; gap: 5px; font-size: 9.5pt; }
        .state .glyph { font-weight: 700; width: 12px; text-align: center; }
        .state.approved { color: var(--done); }
        .state.review { color: var(--review-ink); }
        .state.rejected { color: var(--danger); }
        .state.submitted { color: var(--blue); }
        .state.missing { color: var(--ink-muted); }
        .signature { border-top: 1px solid var(--hairline); margin-top: 22px; padding-top: 14px; break-inside: avoid; }
        .signature img { max-height: 70px; max-width: 240px; display: block; margin: 6px 0; }
        .footer { position: fixed; bottom: -10mm; inset-inline: 0; font-size: 8pt; color: var(--ink-muted); display: flex; justify-content: space-between; }
        @yield('style')
    </style>
</head>
<body>
@yield('body')
<script>
    (function () {
        var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
        var loaded = new Promise(function (resolve) {
            if (document.readyState === 'complete') { resolve(); } else { window.addEventListener('load', resolve); }
        });
        Promise.all([fonts, loaded]).then(function () {
            document.documentElement.setAttribute('data-pdf-paginated', 'ready');
        });
    })();
</script>
</body>
</html>
