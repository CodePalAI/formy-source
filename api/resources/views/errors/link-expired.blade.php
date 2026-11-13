<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ trans('messages.http.invalid_signature_title') }}</title>
    <style>
        :root { color-scheme: light; }
        * { box-sizing: border-box; }
        body {
            margin: 0;
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 24px;
            background: #f6f7fb;
            color: #1f2937;
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
            line-height: 1.6;
        }
        .card {
            width: 100%;
            max-width: 520px;
            background: #fff;
            border: 1px solid #e5e7eb;
            border-radius: 16px;
            padding: 40px 32px;
            text-align: center;
            box-shadow: 0 8px 24px rgba(15, 23, 42, .06);
        }
        .icon {
            width: 56px;
            height: 56px;
            margin: 0 auto 20px;
            border-radius: 50%;
            background: #fef3c7;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 28px;
        }
        h1 { margin: 0 0 12px; font-size: 22px; font-weight: 700; color: #111827; }
        p { margin: 0 0 8px; font-size: 15px; color: #4b5563; }
        .help { margin-top: 16px; font-size: 14px; }
        .cta {
            display: inline-block;
            margin-top: 24px;
            padding: 12px 24px;
            border-radius: 10px;
            background: #2563eb;
            color: #fff;
            font-weight: 600;
            font-size: 15px;
            text-decoration: none;
        }
        .cta:hover { background: #1d4ed8; }
    </style>
</head>
<body>
    <main class="card">
        <div class="icon" aria-hidden="true">&#9203;</div>
        <h1>{{ trans('messages.http.invalid_signature_title') }}</h1>
        <p>{{ trans('messages.http.invalid_signature') }}</p>
        <p class="help">{{ trans('messages.http.invalid_signature_help') }}</p>
        @if (!empty($appUrl))
            <a class="cta" href="{{ $appUrl }}">{{ trans('messages.http.invalid_signature_cta') }}</a>
        @endif
    </main>
</body>
</html>
