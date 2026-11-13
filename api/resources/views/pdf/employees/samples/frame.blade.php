{{--
    Frame for the sample-set assets `employees:build-samples` renders once with
    a local headless Chrome. Every sheet is one image (or one PDF page). When
    `$only` is set, the other sheets are hidden so a screenshot of the viewport
    is that sheet. A script records where the `[data-spot]` and `[data-slot]`
    boxes are, and each sheet's text, for the command to read back.
--}}
<!doctype html>
<html lang="he" dir="rtl">
<head>
    <meta charset="utf-8">
    <title>Formy sample</title>
    <style>
        {!! $fontFace !!}
        @page { size: {{ $pageSize ?? 'A4' }}; margin: 0; }
        * { box-sizing: border-box; }
        html, body { margin: 0; padding: 0; background: {{ ($transparent ?? false) ? 'transparent' : '#fff' }}; }
        body { font-family: 'Rubik', Arial, sans-serif; color: #25252f; -webkit-print-color-adjust: exact; print-color-adjust: exact;
               font-variant-numeric: tabular-nums; }
        .sheet { position: relative; width: {{ $width }}; height: {{ $height }}; overflow: hidden; break-after: page; }
        .sheet:last-of-type { break-after: auto; }
        @if (! empty($only))
            .sheet:not([data-sheet="{{ $only }}"]) { display: none; }
        @endif
        .ltr { direction: ltr; unicode-bidi: isolate; display: inline-block; }
        .stamp { position: absolute; pointer-events: none; font-weight: 800; letter-spacing: 0.04em; white-space: nowrap; }
        @yield('style')
    </style>
</head>
<body>
@yield('body')
<script>
    (function () {
        function box(el, sheet) {
            var r = el.getBoundingClientRect(), s = sheet.getBoundingClientRect();
            return { x: (r.left - s.left) / s.width, y: (r.top - s.top) / s.height, w: r.width / s.width, h: r.height / s.height };
        }
        function measure() {
            var out = { sheets: [] };
            document.querySelectorAll('.sheet').forEach(function (sheet) {
                var entry = { number: Number(sheet.getAttribute('data-sheet')), text: sheet.innerText, spots: [], slots: [], rows: [] };
                sheet.querySelectorAll('[data-spot]').forEach(function (el) {
                    var b = box(el, sheet);
                    b.key = el.getAttribute('data-spot');
                    b.label = el.getAttribute('data-label') || '';
                    entry.spots.push(b);
                });
                sheet.querySelectorAll('[data-slot]').forEach(function (el) {
                    var b = box(el, sheet);
                    b.key = el.getAttribute('data-slot');
                    entry.slots.push(b);
                });
                sheet.querySelectorAll('[data-row]').forEach(function (el) {
                    var b = box(el, sheet);
                    b.key = el.getAttribute('data-row');
                    entry.rows.push(b);
                });
                out.sheets.push(entry);
            });
            document.documentElement.setAttribute('data-measure', JSON.stringify(out));
        }
        var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
        fonts.then(function () {
            measure();
            document.documentElement.setAttribute('data-pdf-paginated', 'ready');
        });
    })();
</script>
</body>
</html>
