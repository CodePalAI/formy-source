@php($isHebrew = app()->getLocale() !== 'en')
@if($isHebrew)
<p>שלום,</p>
<p>מצורף קישור לעותק התיעוד עבור האישור האלקטרוני שנקלט ב-Formy. התיעוד מוגן רק לאחר השלמת העיבוד; מצב העיבוד מוצג בקישור.</p>
<p>הקישור תקף למשך {{ $expiresDays }} ימים. כל מי שמחזיק בקישור יכול לפתוח ולהוריד את העותק, לכן אין להעביר אותו למי שאינו אמור לקבל גישה.</p>
<p><a href="{{ $link }}">פתיחת העותק</a></p>
<p>תיעוד מוגן הוא תיעוד ש-Formy חתמה ושמרה כדי לאפשר בדיקה שהמידע לא השתנה מאז החתימה. זוהי חתימה אלקטרונית רגילה, ולא חתימה אלקטרונית מאובטחת או מאושרת. אישור השלמה הוא מסמך ש-Formy מפיקה, ואינו תעודה דיגיטלית של גורם מאשר. אין כאן הבטחה לתוקף משפטי.</p>
@else
<p>Hello,</p>
<p>Here is a link to the evidence copy for the electronic approval recorded in Formy. Evidence is protected only after processing completes; the link shows its status.</p>
<p>The link expires in {{ $expiresDays }} days. Anyone with the link can open and download the copy, so do not forward it to someone who should not have access.</p>
<p><a href="{{ $link }}">Open the copy</a></p>
<p>Protected evidence is evidence Formy sealed and preserved so it can be checked for changes after sealing. This is an ordinary electronic signature, not a secure or certified electronic signature. A completion certificate is a record Formy generates, not a certificate issued by a certification authority. Legal validity is not guaranteed.</p>
@endif
