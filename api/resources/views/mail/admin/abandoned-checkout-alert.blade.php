@component('mail::message', [
    'mailSupport' => $mailSupport ?? null,
    'preheader' => 'מישהו פתח תשלום ולא שילם. עכשיו, כשההחלטה עוד פתוחה, זה הזמן לכתוב.',
])

# {{ $safe['failed'] ? '⚠️ ניסיון תשלום שנכשל' : '💳 תשלום שלא הושלם' }}

**{{ $safe['name'] }}** · {{ $safe['email'] }} · #{{ $safe['id'] }}

{{ $safe['summary'] }} פעילות אחרונה בתשלום: {{ $safe['last_activity'] }}.

@if($safe['mailto'])
@component('mail::button', ['url' => $safe['mailto']])
{{ $safe['button_label'] }}
@endcomponent

@endif
## ניסיונות התשלום

@foreach($safe['attempts'] as $line)
- {{ $line }}
@endforeach

ניסיונות תשלום ב-24 השעות האחרונות: {{ $safe['attempt_count'] }}

## החשבון

@foreach($safe['account'] as $line)
- {{ $line }}
@endforeach

## הטיוטה שהכפתור פותח

אפשר לערוך אותה לפני השליחה. שום דבר לא נשלח ללקוח: ההודעה יוצאת רק אם שולחים אותה ידנית.

> **נושא:** {{ $safe['note_subject'] }}
>
@foreach($safe['note_lines'] as $line)
> {{ $line }}
@endforeach

@endcomponent
