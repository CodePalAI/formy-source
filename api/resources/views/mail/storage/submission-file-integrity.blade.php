@use('App\Service\Email\MailMarkdown')
@component('mail::message')

# Submission files missing from storage

{{ $summary }} on **{{ $appName }}**.

A submission recorded a file name, but the file is not where the download route
looks for it. Anyone opening these attachments gets an error instead of the file.

**Checked:** {{ $checked }} file reference(s)
**Affected:** {{ $total }}

---

@foreach($problems as $problem)
- `{{ $problem['state'] }}` — form {{ $problem['form_id'] }} / submission {{ $problem['submission_id'] }}: {!! MailMarkdown::text($problem['name']) !!}
@endforeach

@if($total > count($problems))
_…and {{ $total - count($problems) }} more._
@endif

---

`recoverable` entries still have a copy in temporary storage and can be restored with:

```
php artisan submissions:recover-files
```

`missing` entries have no copy left anywhere and need investigating.

@endcomponent
