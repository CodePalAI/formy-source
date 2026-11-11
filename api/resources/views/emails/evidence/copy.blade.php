@php($isHebrew = app()->getLocale() !== 'en')
@if($isHebrew)
<p>שלום,</p>
<p>מצורף קישור לעותק של תיעוד מוגן עבור האישור האלקטרוני שנקלט ב-Formy.</p>
<p>הקישור תקף למשך {{ $expiresDays }} ימים. כל מי שמחזיק בקישור יכול לפתוח ולהוריד את העותק, לכן אין להעביר אותו למי שאינו אמור לקבל גישה.</p>
<p><a href="{{ $link }}">פתיחת העותק</a></p>
<p>תיעוד מוגן הוא תיעוד ש-Formy חתמה ושמרה כדי לאפשר בדיקה שהמידע לא השתנה מאז החתימה. זה אינו חתימה אלקטרונית מאובטחת או מאושרת.</p>
@else
<p>Hello,</p>
<p>Here is a link to a Protected evidence copy for the electronic approval recorded in Formy.</p>
<p>The link expires in {{ $expiresDays }} days. Anyone with the link can open and download the copy, so do not forward it to someone who should not have access.</p>
<p><a href="{{ $link }}">Open the copy</a></p>
<p>Protected evidence is evidence Formy sealed and preserved so it can be checked for changes after sealing. It is not a secure or certified electronic signature.</p>
@endif
