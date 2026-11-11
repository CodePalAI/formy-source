{{--
    Synthetic sample documents for the sample hires, plainly stamped "דוגמה":
    an ID card and its appendix (photographed on a dark surface), a bank
    confirmation, a police certificate, a pension form and a form 101. No real
    person, bank, fund or official form. The hire's name and ID number go into
    the `data-slot` boxes when the sample set loads.
--}}
@extends('pdf.employees.samples.frame')

@section('style')
    .stamp.big { left: 50%; top: 52%; transform: translate(-50%, -50%) rotate(-22deg); font-size: 96pt; color: rgba(194, 31, 31, 0.16);
                 border: 8px solid rgba(194, 31, 31, 0.16); border-radius: 22px; padding: 0 34px; }
    .slot { display: inline-block; vertical-align: bottom; min-height: 1.5em; }
    .muted { color: #68687c; }

    .surface { width: 100%; height: 100%; background: radial-gradient(120% 120% at 30% 20%, #4a4f5a 0%, #2b2e35 55%, #1f2126 100%);
               display: flex; align-items: center; justify-content: center; }
    .card { position: relative; width: 640px; height: 404px; border-radius: 22px; overflow: hidden; transform: rotate(-1.6deg);
            box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45); background: linear-gradient(160deg, #f4f7fb 0%, #e7eef6 60%, #dfe8f2 100%); }
    .card .band { height: 64px; background: linear-gradient(90deg, #1e4f8f, #2f6db5); color: #fff; display: flex; align-items: center;
                  justify-content: space-between; padding: 0 22px; }
    .card .band .title { font-size: 23px; font-weight: 700; }
    .card .band .note { font-size: 13px; opacity: 0.9; }
    .card .body { display: flex; gap: 22px; padding: 20px 24px 0; }
    .card .fields { flex: 1; font-size: 16px; line-height: 1.45; }
    .card .label { color: #4b5875; font-size: 12.5px; }
    .card .value { font-weight: 600; font-size: 17px; margin-bottom: 7px; }
    .card .slot { width: 290px; height: 30px; }
    .card .photo { width: 150px; height: 190px; border-radius: 10px; background: #cfd9e6; display: flex; align-items: flex-end;
                   justify-content: center; overflow: hidden; border: 1px solid #b8c6d8; }
    .card .foot { position: absolute; bottom: 12px; inset-inline: 24px; font-size: 12px; color: #4b5875; display: flex; justify-content: space-between; }
    .card .stamp.big { font-size: 74pt; border-width: 6px; color: rgba(194, 31, 31, 0.28); border-color: rgba(194, 31, 31, 0.28); }

    .paper { position: relative; width: 680px; height: 440px; background: #fbfaf6; transform: rotate(1.2deg); box-shadow: 0 16px 36px rgba(0, 0, 0, 0.45);
             padding: 26px 30px; font-size: 16px; line-height: 1.6; }
    .paper h1 { font-size: 22px; margin: 0 0 4px; }
    .paper .row { display: flex; gap: 10px; align-items: flex-end; margin: 6px 0; }
    .paper .row .k { width: 120px; color: #4b5875; font-size: 14px; }
    .paper .slot { width: 300px; height: 30px; border-bottom: 1px dotted #9aa5b8; }
    .paper .stamp.big { font-size: 70pt; border-width: 6px; color: rgba(194, 31, 31, 0.24); border-color: rgba(194, 31, 31, 0.24); }

    .letter { padding: 22mm 22mm 24mm; font-size: 11.5pt; line-height: 1.75; }
    .letter .head { display: flex; justify-content: space-between; align-items: center; padding-bottom: 12px; border-bottom: 2px solid var(--accent, #1e4f8f); margin-bottom: 26px; }
    .letter .logo { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 17pt; color: var(--accent, #1e4f8f); }
    .letter .logo i { display: inline-block; width: 34px; height: 34px; border-radius: 9px; background: var(--accent, #1e4f8f); }
    .letter h1 { font-size: 18pt; margin: 0 0 6px; }
    .letter .facts { margin: 22px 0; border: 1px solid #dbe5f1; border-radius: 10px; overflow: hidden; }
    .letter .facts .row { display: flex; align-items: center; min-height: 13mm; border-bottom: 1px solid #ededf2; padding: 0 14px; }
    .letter .facts .row:last-child { border-bottom: 0; }
    .letter .facts .k { width: 52mm; color: #68687c; }
    .letter .facts .slot { width: 80mm; height: 9mm; }
    .letter .boxes { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 22px; margin: 16px 0; }
    .letter .boxes div::before { content: ''; display: inline-block; width: 12px; height: 12px; border: 1.5px solid #68687c; border-radius: 3px;
                                 margin-inline-end: 8px; vertical-align: -1px; }
    .letter .sign { display: flex; justify-content: space-between; margin-top: 36px; color: #68687c; font-size: 10pt; }
    .letter .sign div { width: 62mm; border-top: 1px solid #25252f; padding-top: 4px; }
    .letter .foot { position: absolute; bottom: 12mm; inset-inline: 22mm; font-size: 9pt; color: #b42318; font-weight: 600;
                    border-top: 1px solid #ededf2; padding-top: 6px; }
@endsection

@section('body')
    @switch($doc)
        @case('id_front')
            <section class="sheet" data-sheet="1">
                <div class="surface">
                    <div class="card">
                        <div class="band"><span class="title">תעודת זהות — דוגמה</span><span class="note">מסמך לדוגמה. לא תעודה אמיתית</span></div>
                        <div class="body">
                            <div class="fields">
                                <div class="label">שם</div>
                                <div class="value"><span class="slot" data-slot="name"></span></div>
                                <div class="label">מספר זהות</div>
                                <div class="value"><span class="slot" data-slot="id"></span></div>
                                <div class="label">תאריך לידה</div>
                                <div class="value"><span class="ltr">01/01/1990</span></div>
                                <div class="label">תאריך הנפקה</div>
                                <div class="value"><span class="ltr">01/01/2020</span></div>
                            </div>
                            <div class="photo">
                                <svg width="132" height="170" viewBox="0 0 132 170" aria-hidden="true">
                                    <circle cx="66" cy="62" r="34" fill="#8fa3bd"/>
                                    <path d="M8 170c4-44 28-66 58-66s54 22 58 66z" fill="#8fa3bd"/>
                                </svg>
                            </div>
                        </div>
                        <div class="foot"><span>Formy · נתונים לדוגמה</span><span>דוגמה</span></div>
                        <div class="stamp big">דוגמה</div>
                    </div>
                </div>
            </section>
            @break

        @case('id_appendix')
            <section class="sheet" data-sheet="1">
                <div class="surface">
                    <div class="paper">
                        <h1>ספח לתעודת זהות — דוגמה</h1>
                        <div class="muted" style="font-size: 13px; margin-bottom: 12px">מסמך לדוגמה. לא ספח אמיתי</div>
                        <div class="row"><span class="k">שם</span><span class="slot" data-slot="name"></span></div>
                        <div class="row"><span class="k">מספר זהות</span><span class="slot" data-slot="id"></span></div>
                        <div class="row"><span class="k">כתובת</span><span>רחוב הדוגמה 1, עיר הדוגמה</span></div>
                        <div class="row"><span class="k">ילדים</span><span>—</span></div>
                        <div class="stamp big">דוגמה</div>
                    </div>
                </div>
            </section>
            @break

        @case('bank')
            <section class="sheet letter" data-sheet="1" style="--accent: #0f6b5c">
                <div class="head"><span class="logo"><i></i>בנק הדוגמה</span><span class="muted">סניף 123 · מסמך לדוגמה</span></div>
                <h1>אישור ניהול חשבון (דוגמה)</h1>
                <p>לכל מאן דבעי,</p>
                <p>הננו לאשר כי החשבון שלהלן מתנהל בסניפנו. זהו מסמך לדוגמה של Formy, ואין לו תוקף.</p>
                <div class="facts">
                    <div class="row"><span class="k">שם בעל החשבון</span><span class="slot" data-slot="name"></span></div>
                    <div class="row"><span class="k">מספר זהות</span><span class="slot" data-slot="id"></span></div>
                    <div class="row"><span class="k">מספר סניף</span><span class="ltr">123</span></div>
                    <div class="row"><span class="k">מספר חשבון</span><span class="ltr">456789</span></div>
                    <div class="row"><span class="k">סוג החשבון</span><span>עובר ושב</span></div>
                </div>
                <div class="sign"><div>חתימה וחותמת הסניף</div><div>תאריך</div></div>
                <div class="stamp big">דוגמה</div>
                <div class="foot">מסמך לדוגמה בלבד. בנק הדוגמה אינו בנק אמיתי.</div>
            </section>
            @break

        @case('police')
            <section class="sheet letter" data-sheet="1" style="--accent: #1d3a7a">
                <div class="head"><span class="logo"><i></i>אישור משטרה (דוגמה)</span><span class="muted">מסמך לדוגמה</span></div>
                <h1>אישור לפי החוק למניעת העסקה של עברייני מין במוסדות מסוימים</h1>
                <p class="muted">מסמך לדוגמה. לא הונפק על ידי משטרת ישראל, ואין לו תוקף.</p>
                <div class="facts">
                    <div class="row"><span class="k">שם</span><span class="slot" data-slot="name"></span></div>
                    <div class="row"><span class="k">מספר זהות</span><span class="slot" data-slot="id"></span></div>
                    <div class="row"><span class="k">מטרת האישור</span><span>העסקה במוסד המספק שירותים לקטינים</span></div>
                    <div class="row"><span class="k">תוצאת הבדיקה</span><span>נוסח לדוגמה בלבד</span></div>
                </div>
                <div class="sign"><div>חתימת הגורם המאשר</div><div>תאריך</div></div>
                <div class="stamp big">דוגמה</div>
                <div class="foot">מסמך לדוגמה בלבד, שנוצר כדי להדגים את Formy.</div>
            </section>
            @break

        @case('pension')
            <section class="sheet letter" data-sheet="1" style="--accent: #6b3fa0">
                <div class="head"><span class="logo"><i></i>קרן הדוגמה לפנסיה</span><span class="muted">מסמך לדוגמה</span></div>
                <h1>טופס הצטרפות לקרן פנסיה מקיפה (דוגמה)</h1>
                <p class="muted">קרן הדוגמה לפנסיה אינה קרן אמיתית. הטופס נועד להדגים את Formy.</p>
                <div class="facts">
                    <div class="row"><span class="k">שם העמית/ה</span><span class="slot" data-slot="name"></span></div>
                    <div class="row"><span class="k">מספר זהות</span><span class="slot" data-slot="id"></span></div>
                    <div class="row"><span class="k">מסלול השקעה</span><span>מסלול כללי</span></div>
                    <div class="row"><span class="k">דמי ניהול</span><span>יפורטו כאן</span></div>
                </div>
                <div class="boxes"><div>הפקדות שכיר</div><div>הפקדות מעסיק</div><div>ביטוח נכות</div><div>ביטוח שארים</div></div>
                <div class="sign"><div>חתימת העמית/ה</div><div>תאריך</div></div>
                <div class="stamp big">דוגמה</div>
                <div class="foot">מסמך לדוגמה בלבד.</div>
            </section>
            @break

        @case('form_101')
            <section class="sheet letter" data-sheet="1" style="--accent: #8a5a00">
                <div class="head"><span class="logo"><i></i>טופס 101 (דוגמה)</span><span class="muted">מסמך לדוגמה</span></div>
                <h1>כרטיס עובד (דוגמה)</h1>
                <p class="muted">מסמך לדוגמה בלבד. הטופס האמיתי הוא הטופס הרשמי של רשות המסים.</p>
                <h3 style="margin: 18px 0 0">פרטי העובד</h3>
                <div class="facts">
                    <div class="row"><span class="k">שם</span><span class="slot" data-slot="name"></span></div>
                    <div class="row"><span class="k">מספר זהות</span><span class="slot" data-slot="id"></span></div>
                    <div class="row"><span class="k">מצב משפחתי</span><span>—</span></div>
                </div>
                <h3 style="margin: 18px 0 0">פרטי המעסיק</h3>
                <div class="facts">
                    <div class="row"><span class="k">שם המעסיק</span><span>הארגון לדוגמה</span></div>
                </div>
                <div class="boxes"><div>תושב/ת ישראל</div><div>אין לי הכנסות נוספות</div><div>נקודות זיכוי (יפורט)</div><div>תיאום מס (יפורט)</div></div>
                <div class="sign"><div>חתימת העובד/ת</div><div>תאריך</div></div>
                <div class="stamp big">דוגמה</div>
                <div class="foot">מסמך לדוגמה בלבד.</div>
            </section>
            @break
    @endswitch
@endsection
