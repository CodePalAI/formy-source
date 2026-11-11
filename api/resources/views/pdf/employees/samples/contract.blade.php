{{--
    The sample employment contract: two A4 pages, plainly a sample, with the
    labelled blanks (`data-spot`) Formy fills with each hire's details.
--}}
@extends('pdf.employees.samples.frame')

@section('style')
    .sheet { padding: 20mm 20mm 22mm; font-size: 10.5pt; line-height: 1.75; }
    .watermark { left: 50%; top: 50%; transform: translate(-50%, -50%) rotate(-28deg); font-size: 120pt; color: rgba(37, 99, 235, 0.06); }
    .ribbon { display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #25252f; padding-bottom: 8px; margin-bottom: 18px; }
    .ribbon .org { font-weight: 600; font-size: 10pt; color: #68687c; }
    .ribbon .tag { font-size: 8.5pt; font-weight: 700; color: #b42318; border: 1.5px solid #b42318; border-radius: 6px; padding: 1px 8px; }
    h1 { font-size: 21pt; font-weight: 700; margin: 0 0 2px; letter-spacing: -0.01em; }
    .sub { color: #68687c; margin: 0 0 18px; font-size: 10pt; }
    h2 { font-size: 11.5pt; font-weight: 700; margin: 18px 0 6px; }
    p { margin: 0 0 8px; }
    .blank { display: inline-block; vertical-align: bottom; height: 7.2mm; border-bottom: 1px solid #25252f; margin: 0 4px; }
    .party { margin: 0 0 6px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 18px; margin: 8px 0 4px; }
    .grid .row { display: flex; align-items: flex-end; gap: 6px; white-space: nowrap; }
    .grid .row .blank { flex: 1; margin: 0; }
    .placeholder { color: #68687c; }
    .signs { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 34px; }
    .signs .line { border-bottom: 1px solid #25252f; height: 16mm; }
    .signs .caption { font-size: 9.5pt; color: #68687c; margin-top: 4px; }
    .foot { position: absolute; bottom: 10mm; inset-inline: 20mm; display: flex; justify-content: space-between; font-size: 8.5pt; color: #68687c;
            border-top: 1px solid #ededf2; padding-top: 6px; }
    .foot strong { color: #b42318; font-weight: 700; }
@endsection

@section('body')
    <section class="sheet" data-sheet="1">
        <div class="stamp watermark">דוגמה</div>
        <div class="ribbon"><span class="org">נוסח לדוגמה של Formy</span><span class="tag">דוגמה</span></div>
        <h1>הסכם העסקה (דוגמה)</h1>
        <p class="sub">דוגמה. לא חוזה אמיתי. תנאי ההעסקה המלאים יפורטו כאן.</p>

        <p class="party">שנערך ונחתם ביום <span class="blank" style="width: 34mm" data-spot="today" data-label="תאריך"></span></p>
        <p class="party">בין: <span class="blank" style="width: 70mm" data-spot="org_name" data-label="שם המעסיק"></span> (להלן: ״המעסיק״)</p>
        <p class="party">לבין: <span class="blank" style="width: 62mm" data-spot="full_name" data-label="שם העובד/ת"></span>
            מספר זהות <span class="blank" style="width: 36mm" data-spot="id_number" data-label="מספר זהות"></span> (להלן: ״העובד/ת״)</p>

        <h2>1. פרטי ההעסקה</h2>
        <div class="grid">
            <div class="row">שם העובד/ת:<span class="blank" data-spot="full_name" data-label="שם העובד/ת"></span></div>
            <div class="row">מספר זהות:<span class="blank" data-spot="id_number" data-label="מספר זהות"></span></div>
            <div class="row">תפקיד:<span class="blank" data-spot="role" data-label="תפקיד"></span></div>
            <div class="row">שכר לשעה:<span class="blank" data-spot="hourly_rate" data-label="שכר לשעה"></span></div>
            <div class="row">תאריך תחילת עבודה:<span class="blank" data-spot="start_date" data-label="תאריך תחילת עבודה"></span></div>
            <div class="row">מקום עבודה:<span class="blank" data-spot="site" data-label="מקום עבודה"></span></div>
        </div>

        <h2>2. היקף המשרה ושעות העבודה</h2>
        <p class="placeholder">תנאי ההעסקה המלאים יפורטו כאן: היקף המשרה, ימי העבודה והשעות, לפי סידור העבודה בארגון.</p>

        <h2>3. השכר והתשלום</h2>
        <p class="placeholder">כאן יפורטו מועד תשלום השכר, אופן הדיווח על שעות העבודה והחזר הוצאות הנסיעה.</p>

        <h2>4. תקופת ניסיון והודעה מוקדמת</h2>
        <p class="placeholder">כאן יפורטו תקופת הניסיון, אם יש, וההודעה המוקדמת לפני סיום העבודה.</p>

        <h2>5. חופשה, מחלה וזכויות סוציאליות</h2>
        <p class="placeholder">כאן יפורטו ימי החופשה והמחלה, ההפרשות לפנסיה וההטבות הנוספות.</p>

        <div class="foot"><span><strong>דוגמה. לא חוזה אמיתי</strong></span><span>עמוד 1 מתוך 2</span></div>
    </section>

    <section class="sheet" data-sheet="2">
        <div class="stamp watermark">דוגמה</div>
        <div class="ribbon"><span class="org">הסכם העסקה (דוגמה)</span><span class="tag">דוגמה</span></div>

        <h2>6. סודיות</h2>
        <p class="placeholder">כאן יפורטו ההתחייבויות לשמירה על מידע שהעובד/ת נחשף/ת אליו בעבודה.</p>

        <h2>7. כללי</h2>
        <p class="placeholder">כאן יפורטו נהלי הארגון החלים על העובד/ת, ודרכי העדכון של פרטים אישיים.</p>
        <p class="placeholder">הסכם זה הוא נוסח לדוגמה בלבד, שנועד להדגים את Formy. אין לו תוקף, ואין לחתום עליו כהסכם אמיתי.</p>

        <h2>8. אישור העובד/ת</h2>
        <p>אני, <span class="blank" style="width: 62mm" data-spot="full_name" data-label="שם העובד/ת"></span>, קראתי את ההסכם ואני מאשר/ת את תנאיו.</p>

        <div class="signs">
            <div><div class="line"></div><div class="caption">חתימת המעסיק</div></div>
            <div><div class="line"></div><div class="caption">חתימת העובד/ת</div></div>
        </div>
        <p style="margin-top: 18px">תאריך: <span class="blank" style="width: 34mm" data-spot="today" data-label="תאריך"></span></p>

        <div class="foot"><span><strong>דוגמה. לא חוזה אמיתי</strong></span><span>עמוד 2 מתוך 2</span></div>
    </section>
@endsection
