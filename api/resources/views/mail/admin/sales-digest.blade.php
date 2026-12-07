@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => 'מי הראה כוונת קנייה ב-24 השעות האחרונות, ואל מי כדאי לפנות היום.',
])

# לידים להיום

אתמול: {{ $safe['totals']['signups'] }} הרשמות, {{ $safe['totals']['responses'] }} תשובות, {{ $safe['totals']['signed'] }} מסמכים חתומים, {{ $safe['totals']['new_subscriptions'] }} מנויים חדשים.

@if(!empty($safe['signer_blocked']))
## 🔥 פגעו בקיר של המסלול
מישהו ניסה לחתום על הטופס שלהם והטופס סירב, תשובות הגיעו בלי הקבצים שהטופס מבקש, או שהאחסון התמלא והטופס לא שמר קובץ או חתימה. הם קיבלו מייל עם קישור לתשלום; שיחה אישית סוגרת את זה.

@foreach($safe['signer_blocked'] as $row)
- **{{ $row['name'] }}** · {{ $row['email'] }} · #{{ $row['id'] }} · {{ collect($row['walls'] ?? ['signatures'])->map(fn ($wall) => ['uploads' => 'קבצים', 'storage' => 'אחסון מלא'][$wall] ?? 'חתימות')->implode(' + ') }} · {{ implode(', ', $row['forms']) }} ({{ $row['times'] }} פעמים){{ $row['notes'] ?? '' }} · [פרטים]({{ $row['lookup_url'] }})
@endforeach
@endif

@if(!empty($safe['trials_ended']))
## ⌛ הניסיון נגמר ועדיין לא עברו למנוי
חזרו למסלול החינמי ב-{{ \App\Service\Sales\SalesDigest::TRIAL_ENDED_DAYS }} הימים האחרונים. עכשיו הם מרגישים מה חסר, וזה הזמן לשיחה.

@foreach($safe['trials_ended'] as $row)
- **{{ $row['name'] }}** · {{ $row['email'] }} · #{{ $row['id'] }} · {{ $row['tier'] }}, {{ \App\Mail\SalesDigestMail::endedAgo($row['days_ago']) }} ({{ $row['ends_at'] }}) · {{ $row['signed'] }} מסמכים חתומים בתקופה{{ $row['notes'] ?? '' }} · [פרטים]({{ $row['lookup_url'] }})
@endforeach
@endif

@if(!empty($safe['discount_requests']))
## 🎓 בקשות להנחת עמותות וסטודנטים שממתינות להחלטה
ביקשו לשלם בהנחה ומחכים לתשובה. כל יום בלי החלטה הוא תשלום שמחכה.

@foreach($safe['discount_requests'] as $row)
- **{{ $row['name'] }}** · {{ $row['email'] }} · #{{ $row['id'] }} · {{ $row['type'] === 'student' ? 'סטודנט/ית' : 'עמותה' }}: {{ $row['organization'] }} · נשלחה ב-{{ $row['submitted_at'] }}{{ $row['new'] ? ' (חדשה)' : '' }}{{ $row['notes'] ?? '' }} · [לבדיקה]({{ $row['review_url'] }})
@endforeach
@endif

@if(!empty($safe['checkout_interest']))
## 💳 ראו מחירים או פתחו תשלום ולא שילמו
@foreach($safe['checkout_interest'] as $row)
- **{{ $row['name'] }}** · {{ $row['email'] }} · #{{ $row['id'] }} · הכי רחוק: {{ \App\Mail\SalesDigestMail::STAGES[$row['furthest']] ?? $row['furthest'] }}{{ $row['plan'] ? ' ('.$row['plan'].')' : '' }}{{ !empty($row['alerted_at']) ? ' · ✉️ התראה נשלחה ב-'.$row['alerted_at']->copy()->setTimezone(config('email.send_window.timezone', 'Asia/Jerusalem'))->format('H:i') : '' }}{{ $row['notes'] ?? '' }} · [פרטים]({{ $row['lookup_url'] }})
@endforeach
@endif

@if(!empty($safe['trials_ending']))
## ⏳ תקופת ניסיון מסתיימת בקרוב
@foreach($safe['trials_ending'] as $row)
- **{{ $row['name'] }}** · {{ $row['email'] }} · #{{ $row['id'] }} · {{ $row['tier'] }}, {{ \App\Mail\SalesDigestMail::endsIn($row['days_left'], $row['ends_time'] ?? null) }} ({{ $row['ends_at'] }}) · {{ $row['signed'] }} מסמכים חתומים בתקופה{{ $row['notes'] ?? '' }} · [פרטים]({{ $row['lookup_url'] }})
@endforeach
@endif

@if(!empty($safe['near_quota']))
## 📈 קרובים למכסת המסמכים החתומים החודש
@foreach($safe['near_quota'] as $row)
- **{{ $row['name'] }}** · {{ $row['email'] }} · #{{ $row['id'] }} · {{ $row['tier'] }} · {{ $row['used'] }} מתוך {{ $row['allowance'] }}{{ $row['notes'] ?? '' }} · [פרטים]({{ $row['lookup_url'] }})
@endforeach
@endif

@if(!empty($safe['trials_started']))
## 🎁 התחילו תקופת ניסיון
@foreach($safe['trials_started'] as $row)
- **{{ $row['name'] }}** · {{ $row['email'] }} · #{{ $row['id'] }} · {{ $row['tier'] }} עד {{ $row['ends_at'] }}{{ $row['notes'] ?? '' }} · [פרטים]({{ $row['lookup_url'] }})
@endforeach
@endif

@if(!empty($safe['signups']))
## 👋 הרשמות חדשות
@foreach($safe['signups'] as $row)
- **{{ $row['name'] }}** · {{ $row['email'] }} · #{{ $row['id'] }}@if($row['source']) · מקור: {{ $row['source'] }}@endif · {{ $row['form_count'] }} טפסים, {{ $row['published'] }} פורסמו{{ $row['signature'] ? ', עם חתימה' : '' }}@if(!empty($row['forms'])) · {{ implode(' | ', $row['forms']) }}@endif{{ $row['notes'] ?? '' }}@if(!empty($row['duplicate_of'])) · חשבון כפול? דומה ל-#{{ $row['duplicate_of'] }}@endif · [פרטים]({{ $row['lookup_url'] }})
@endforeach
@endif

@endcomponent
