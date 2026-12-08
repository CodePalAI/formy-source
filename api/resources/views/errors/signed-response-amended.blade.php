<!DOCTYPE html>
<html lang="{{ $locale }}" dir="{{ $locale === 'he' ? 'rtl' : 'ltr' }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>{{ trans('messages.form_submission.pdf_amended_after_signing_title', [], $locale) }}</title>
    <style>
        :root { color-scheme: light; }
        * { box-sizing: border-box; }
        ::selection { background: #dbeafe; color: #1e3a8a; }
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
        main {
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
            color: #b45309;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .icon svg { width: 28px; height: 28px; }
        h1 { margin: 0 0 12px; font-size: 22px; font-weight: 700; color: #111827; text-wrap: balance; }
        p { margin: 0 auto 8px; max-width: 46ch; font-size: 15px; color: #4b5563; }
        .help { margin-top: 16px; font-size: 14px; }
        @media (max-width: 420px) { main { padding: 32px 20px; } }
    </style>
</head>
<body>
    <main>
        <div class="icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/>
                <path d="M14 2v4a2 2 0 0 0 2 2h4"/>
                <path d="m14.5 12.5-5 5"/>
                <path d="m9.5 12.5 5 5"/>
            </svg>
        </div>
        <h1>{{ trans('messages.form_submission.pdf_amended_after_signing_title', [], $locale) }}</h1>
        <p>{{ trans('messages.form_submission.pdf_amended_after_signing', [], $locale) }}</p>
        <p class="help">{{ trans('messages.form_submission.pdf_amended_after_signing_help', [], $locale) }}</p>
    </main>
</body>
</html>
