{{-- Static and system-fonted, so it is print-ready as parsed. Without the flag, BrowsershotPdfDriver waits out every pagination timeout before printing. --}}
<!doctype html>
<html lang="he" dir="rtl" data-pdf-paginated="ready">
<head>
    <meta charset="utf-8">
    <style>
        body { font-family: DejaVu Sans, Arial, sans-serif; color: #111827; margin: 32px; line-height: 1.55; }
        h1 { margin-bottom: 8px; }
        table { width: 100%; border-collapse: collapse; margin: 18px 0; }
        th, td { border: 1px solid #e5e7eb; padding: 8px; text-align: start; vertical-align: top; }
        .en { direction: ltr; text-align: left; margin-top: 28px; border-top: 2px solid #e5e7eb; padding-top: 20px; }
    </style>
</head>
<body>
    <h1>אישור השלמה</h1>
    <p>מסמך ש-Formy מפיקה, ואינו תעודה דיגיטלית של גורם מאשר.</p>
    <p><strong>{{ $levelHe }}</strong> — {{ $descriptionHe }}</p>
    <p>זוהי חתימה אלקטרונית רגילה, ולא חתימה אלקטרונית מאובטחת או מאושרת. יישום Formy ומסד הנתונים שלו פועלים ב-AWS בארצות הברית. טרם נערכה ביקורת אבטחה עצמאית.</p>
    <p>אחסון לכתיבה בלבד למשך 30 יום מרגע החתימה, ולאחר מכן רישום יומי מצטבר.</p>
    <table>
        <tr><th>טופס</th><td>{{ data_get($approval, 'form.title') }}</td></tr>
        <tr><th>מטרה</th><td>{{ $request->purpose_code }}</td></tr>
        <tr><th>תפקיד החותם</th><td>{{ $request->signer_capacity }}</td></tr>
        <tr><th>מועד התיעוד</th><td>{{ data_get($consent, 'platform_recorded_at') }} לפי שעון השרתים של Formy</td></tr>
        <tr><th>מועד השלמה</th><td>{{ optional($request->completed_at)->toISOString() }} לפי שעון השרתים של Formy</td></tr>
        <tr><th>ערוץ אימות</th><td>{{ $verification['he'] }}@if ($verification['destination']) — <bdi dir="ltr">{{ $verification['destination'] }}</bdi>@endif</td></tr>
        <tr><th>Completion ID</th><td>{{ $request->completion_id }}</td></tr>
        <tr><th>Completion digest</th><td>{{ $request->completion_digest }}</td></tr>
    </table>
    @if ($request->signer_capacity !== 'self')
        <p>התפקיד הוצהר על ידי החותם ולא נבדק על ידי Formy.</p>
    @endif
    <p>ניתן לבדוק ללא חיבור לרשת שהתיעוד לא השתנה מאז ש-Formy חתמה עליו באמצעות חבילת התיעוד ואוסף המפתחות הפומבי.</p>
    <p>קוד חד-פעמי מאמת גישה לערוץ שאליו נשלח, ולא את זהות החותם או סמכותו. זמני השרת אינם חותמת זמן מהימנה. אין כאן הבטחה לתוקף משפטי או לקבלת המסמך אצל גורם מסוים.</p>

    <section class="en" dir="ltr">
        <h1>Completion certificate</h1>
        <p>a record Formy generates, not a certificate issued by a certification authority.</p>
        <p><strong>{{ $levelEn }}</strong> — {{ $descriptionEn }}</p>
        <p>This is an ordinary electronic signature, not a secure or certified electronic signature. The Formy application and its database run in AWS in the United States. No independent security audit has been performed yet.</p>
        <p>Write-once storage for 30 days from sealing, and a cumulative daily record after that.</p>
        <table>
            <tr><th>Form</th><td>{{ data_get($approval, 'form.title') }}</td></tr>
            <tr><th>Purpose</th><td>{{ $request->purpose_code }}</td></tr>
            <tr><th>Signer capacity</th><td>{{ $request->signer_capacity }}</td></tr>
            <tr><th>Recorded</th><td>{{ data_get($consent, 'platform_recorded_at') }} according to Formy's servers</td></tr>
            <tr><th>Completed</th><td>{{ optional($request->completed_at)->toISOString() }} according to Formy's servers</td></tr>
            <tr><th>Verification channel</th><td>{{ $verification['en'] }}@if ($verification['destination']) — <bdi dir="ltr">{{ $verification['destination'] }}</bdi>@endif</td></tr>
            <tr><th>Completion ID</th><td>{{ $request->completion_id }}</td></tr>
            <tr><th>Completion digest</th><td>{{ $request->completion_digest }}</td></tr>
        </table>
        @if ($request->signer_capacity !== 'self')
            <p>Declared by the signer, not checked by Formy.</p>
        @endif
        <p>The evidence package can be checked offline to show the evidence has not changed since Formy sealed it.</p>
        <p>A one-time code verifies access to its delivery channel, not the signer's identity or authority. Server times are not trusted timestamps. Legal validity or acceptance by any particular recipient is not guaranteed.</p>
    </section>
</body>
</html>
