{{-- Static and system-fonted, with signatures inlined as data URIs, so it is print-ready as parsed. Without the flag, BrowsershotPdfDriver waits out every pagination timeout before printing. --}}
<!doctype html>
<html lang="{{ $approval['form']['language'] ?? 'he' }}" dir="{{ $direction }}" data-pdf-paginated="ready">
<head>
    <meta charset="utf-8">
    <style>
        body { font-family: DejaVu Sans, Arial, sans-serif; color: #111827; margin: 32px; line-height: 1.55; }
        h1, h2 { margin: 0 0 16px; }
        .meta { color: #4b5563; font-size: 12px; margin-bottom: 24px; }
        .item { border-top: 1px solid #e5e7eb; padding: 12px 0; }
        .label { font-weight: 700; }
        pre { white-space: pre-wrap; font-family: inherit; margin: 6px 0 0; }
    </style>
</head>
<body>
    <h1>{{ $approval['form']['title'] ?? ($definition['definition']['title'] ?? 'Formy') }}</h1>
    <div class="meta">
        Request: {{ $request->id }}<br>
        Approval input digest: {{ $request->approval_input_digest }}<br>
        Time recorded by Formy's servers / מועד לפי שעון השרתים של Formy: {{ $consent['platform_recorded_at'] ?? '' }}
    </div>

    @foreach (($approval['content'] ?? []) as $item)
        <div class="item">
            @if (($item['kind'] ?? null) === 'block')
                <div class="label">{{ $item['block_type'] ?? 'block' }}</div>
                <pre>{{ $item['text'] ?? '' }}</pre>
            @else
                <div class="label">{{ $item['label'] ?? $item['id'] ?? 'field' }}</div>
                @if (($item['field_type'] ?? null) === 'signature' && is_array($item['value'] ?? null) && isset($signatureImages[$item['value']['digest'] ?? '']))
                    <img src="{{ $signatureImages[$item['value']['digest']] }}" alt="signature" style="max-width: 320px; max-height: 160px; margin-top: 8px;">
                    <pre>{{ json_encode($item['value'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) }}</pre>
                @else
                    <pre>{{ is_scalar($item['value'] ?? null) ? $item['value'] : json_encode($item['value'] ?? null, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) }}</pre>
                @endif
            @endif
        </div>
    @endforeach

    @if (data_get($approval, 'signer_capacity.statement'))
        <h2>הצהרת תפקיד / Capacity statement</h2>
        <p>{{ data_get($approval, 'signer_capacity.statement') }}</p>
        <p>התפקיד הוצהר על ידי החותם ולא נבדק על ידי Formy / declared by the signer, not checked by Formy.</p>
    @endif

    @if (data_get($approval, 'disclosure.text'))
        <h2>Disclosure</h2>
        <p>{{ data_get($approval, 'disclosure.text') }}</p>
    @endif
</body>
</html>
