<template>
  <div
    id="work-hours-calculator"
    class="rounded-2xl border border-brand-200 bg-brand-50/40 p-5 text-start sm:p-7"
  >
    <h2
      id="work-hours-calculator-title"
      class="text-xl font-bold text-neutral-900 sm:text-2xl"
    >
      מחשבון שעות עבודה ושעות נוספות
    </h2>
    <p class="mt-2 text-sm leading-6 text-neutral-700">
      הזינו שעת כניסה, שעת יציאה ואת זמן ההפסקה, וקבלו את סך שעות העבודה נטו, פירוט שעות
      נוספות (125% / 150%) וערך השכר ליום. בהמשך אפשר לבנות דוח נוכחות שבועי או חודשי
      מלא, לסכם שעות ושכר ולהוריד או להדפיס אותו. החישוב להמחשה בלבד ואינו ייעוץ או תחליף
      לתלוש שכר.
    </p>

    <!-- Shared settings: hourly wage + standard day -->
    <div class="mt-5 grid gap-4 sm:grid-cols-2">
      <div>
        <label for="wh-wage" class="block text-sm font-semibold text-neutral-900">
          שכר לשעה (₪), לא חובה
        </label>
        <input
          id="wh-wage"
          v-model.number="hourlyWage"
          type="number"
          dir="ltr"
          inputmode="decimal"
          min="0"
          step="1"
          placeholder="לדוגמה: 50"
          class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
        >
        <p class="mt-1 text-xs text-neutral-500">
          הזינו שכר לשעה כדי לראות גם את ערך השכר היומי והכולל (כולל תוספת שעות נוספות).
        </p>
      </div>
      <div>
        <label for="wh-std" class="block text-sm font-semibold text-neutral-900">
          תקן יום עבודה (שעות)
        </label>
        <select
          id="wh-std"
          v-model.number="stdDayHours"
          class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
        >
          <option :value="8.6">שבוע 5 ימים: 8.6 שעות (42 בשבוע)</option>
          <option :value="8">יום של 8 שעות (סעיף 2 לחוק)</option>
          <option :value="7.6">יום מקוצר בשבוע 5 ימים: 7.6 שעות</option>
          <option :value="7">עבודת לילה, או יום שלפני מנוחה או חג: 7 שעות</option>
        </select>
        <p class="mt-1 text-xs text-neutral-500">
          מעל התקן היומי מתחילות שעות נוספות. ברירת המחדל 8.6 ש' היא יום עבודה רגיל בשבוע
          של 5 ימים במגזר הפרטי.
        </p>
      </div>
    </div>

    <!-- ===================== Part A: single-day calculator ===================== -->
    <div class="mt-7 rounded-xl border border-neutral-200 bg-white p-4 sm:p-5">
      <h3 class="text-base font-bold text-neutral-900 sm:text-lg">
        חישוב יום עבודה בודד
      </h3>

      <div class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label for="wh-start" class="block text-sm font-semibold text-neutral-900">שעת כניסה</label>
          <input
            id="wh-start"
            v-model="dStart"
            type="time"
            dir="ltr"
            class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
        </div>
        <div>
          <label for="wh-end" class="block text-sm font-semibold text-neutral-900">שעת יציאה</label>
          <input
            id="wh-end"
            v-model="dEnd"
            type="time"
            dir="ltr"
            class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
        </div>
        <div>
          <label for="wh-break" class="block text-sm font-semibold text-neutral-900">הפסקה (דקות)</label>
          <input
            id="wh-break"
            v-model.number="dBreak"
            type="number"
            dir="ltr"
            inputmode="numeric"
            min="0"
            step="5"
            class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
        </div>
        <div>
          <label for="wh-daytype" class="block text-sm font-semibold text-neutral-900">סוג יום</label>
          <select
            id="wh-daytype"
            v-model="dDayType"
            class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
            <option value="regular">יום חול</option>
            <option value="rest">מנוחה שבועית / חג</option>
          </select>
        </div>
      </div>

      <!-- Day results -->
      <dl class="mt-5 grid gap-3 sm:grid-cols-3" aria-live="polite">
        <div class="rounded-xl border border-brand-300 bg-brand-50 p-4">
          <dt class="text-xs font-semibold uppercase tracking-wider text-brand-700">סך שעות נטו ביום</dt>
          <dd class="mt-1 text-2xl font-bold text-brand-800">{{ fmtHours(day.netHours) }}</dd>
          <dd class="mt-1 text-xs text-brand-700">{{ hoursToHM(day.netHours) }} שעות, בניכוי הפסקה</dd>
        </div>
        <div class="rounded-xl border border-neutral-200 bg-white p-4">
          <dt class="text-xs font-semibold uppercase tracking-wider text-neutral-500">מתוכן שעות נוספות</dt>
          <dd class="mt-1 text-2xl font-bold text-neutral-900">{{ fmtHours(day.otHours) }}</dd>
          <dd class="mt-1 text-xs text-neutral-500">מעבר לתקן של {{ fmtHours(stdDaySafe) }} ש' ביום</dd>
        </div>
        <div
          v-if="hasWage"
          class="rounded-xl border border-neutral-200 bg-white p-4"
        >
          <dt class="text-xs font-semibold uppercase tracking-wider text-neutral-500">ערך השכר ליום</dt>
          <dd class="mt-1 text-2xl font-bold text-neutral-900">₪{{ fmtMoney(day.pay) }}</dd>
          <dd class="mt-1 text-xs text-neutral-500">{{ fmtHours(day.valueHours) }} שעות ערך × ₪{{ fmtHours(wageSafe) }}</dd>
        </div>
        <div
          v-else
          class="rounded-xl border border-neutral-200 bg-white p-4"
        >
          <dt class="text-xs font-semibold uppercase tracking-wider text-neutral-500">שעות ערך (לתשלום)</dt>
          <dd class="mt-1 text-2xl font-bold text-neutral-900">{{ fmtHours(day.valueHours) }}</dd>
          <dd class="mt-1 text-xs text-neutral-500">משוקלל לפי תעריפי השעות הנוספות</dd>
        </div>
      </dl>

      <!-- Day breakdown -->
      <div class="mt-4 overflow-hidden rounded-xl border border-neutral-200 bg-white">
        <table class="w-full text-start text-sm">
          <caption class="px-4 pt-3 text-start text-xs font-semibold text-neutral-500">
            פירוט השעות לפי תעריף ({{ dDayType === 'rest' ? 'מנוחה שבועית / חג' : 'יום חול' }})
          </caption>
          <thead>
            <tr class="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
              <th class="px-4 py-2 text-start font-semibold">רכיב</th>
              <th class="px-4 py-2 text-start font-semibold">שעות</th>
              <th class="px-4 py-2 text-start font-semibold">תעריף</th>
              <th
                v-if="hasWage"
                class="px-4 py-2 text-start font-semibold"
              >ערך</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-neutral-100">
            <tr>
              <td class="px-4 py-2 text-neutral-800">{{ dDayType === 'rest' ? 'שעות בסיס (מנוחה / חג)' : 'שעות רגילות' }}</td>
              <td class="px-4 py-2 font-medium text-neutral-900">{{ fmtHours(day.regular) }}</td>
              <td class="px-4 py-2 text-neutral-700">{{ pct(day.baseRate) }}</td>
              <td
                v-if="hasWage"
                class="px-4 py-2 font-medium text-neutral-900"
              >₪{{ fmtMoney(day.regular * day.baseRate * wageSafe) }}</td>
            </tr>
            <tr v-if="day.ot1 > 0">
              <td class="px-4 py-2 text-neutral-800">2 שעות נוספות ראשונות</td>
              <td class="px-4 py-2 font-medium text-neutral-900">{{ fmtHours(day.ot1) }}</td>
              <td class="px-4 py-2 text-amber-700">{{ pct(day.rate1) }}</td>
              <td
                v-if="hasWage"
                class="px-4 py-2 font-medium text-neutral-900"
              >₪{{ fmtMoney(day.ot1 * day.rate1 * wageSafe) }}</td>
            </tr>
            <tr v-if="day.ot2 > 0">
              <td class="px-4 py-2 text-neutral-800">שעות נוספות נוספות</td>
              <td class="px-4 py-2 font-medium text-neutral-900">{{ fmtHours(day.ot2) }}</td>
              <td class="px-4 py-2 text-rose-700">{{ pct(day.rate2) }}</td>
              <td
                v-if="hasWage"
                class="px-4 py-2 font-medium text-neutral-900"
              >₪{{ fmtMoney(day.ot2 * day.rate2 * wageSafe) }}</td>
            </tr>
            <tr class="bg-neutral-50">
              <td class="px-4 py-2 font-semibold text-neutral-900">סך הכול</td>
              <td class="px-4 py-2 font-bold text-brand-800">{{ fmtHours(day.netHours) }}</td>
              <td class="px-4 py-2 font-semibold text-neutral-700">{{ fmtHours(day.valueHours) }} ש' ערך</td>
              <td
                v-if="hasWage"
                class="px-4 py-2 font-bold text-brand-800"
              >₪{{ fmtMoney(day.pay) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p class="mt-3 text-sm font-semibold text-neutral-900">{{ day.verdict }}</p>
    </div>

    <!-- ===================== Part B: weekly / monthly timesheet ===================== -->
    <div class="mt-7 rounded-xl border border-neutral-200 bg-white p-4 sm:p-5">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 class="text-base font-bold text-neutral-900 sm:text-lg">דוח נוכחות שבועי או חודשי</h3>
          <p class="mt-1 text-sm text-neutral-600">
            הוסיפו שורה לכל יום עבודה, וקבלו סיכום שעות ושכר לכל התקופה. אפשר להוריד כקובץ
            או להדפיס ולשמור כ-PDF.
          </p>
        </div>
      </div>

      <!-- Report header fields (used in export) -->
      <div class="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label for="wh-emp" class="block text-sm font-semibold text-neutral-900">שם העובד / ת (לדוח)</label>
          <input
            id="wh-emp"
            v-model="employeeName"
            type="text"
            :dir="fieldDir(employeeName)"
            maxlength="80"
            placeholder="לא חובה"
            class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
        </div>
        <div>
          <label for="wh-period" class="block text-sm font-semibold text-neutral-900">תקופה (לדוח)</label>
          <input
            id="wh-period"
            v-model="periodLabel"
            type="text"
            :dir="fieldDir(periodLabel)"
            maxlength="60"
            placeholder="לדוגמה: יוני 2026"
            class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
        </div>
      </div>

      <!-- Rows. `relative` keeps absolutely-positioned `sr-only` labels inside
           the scroll container; without it they escape clipping and widen the page. -->
      <div class="relative mt-4 overflow-x-auto">
        <table class="w-full min-w-[44rem] border-collapse text-start text-sm">
          <thead>
            <tr class="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
              <th class="px-2 py-2 text-start font-semibold">יום / תיאור</th>
              <th class="px-2 py-2 text-start font-semibold">סוג</th>
              <th class="px-2 py-2 text-start font-semibold">כניסה</th>
              <th class="px-2 py-2 text-start font-semibold">יציאה</th>
              <th class="px-2 py-2 text-start font-semibold">הפסקה</th>
              <th class="px-2 py-2 text-start font-semibold">סה"כ</th>
              <th
                v-if="hasWage"
                class="px-2 py-2 text-start font-semibold"
              >שכר</th>
              <th class="px-2 py-2 text-center font-semibold"><span class="sr-only">פעולות</span></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-neutral-100">
            <tr
              v-for="(row, index) in rows"
              :key="row.id"
            >
              <td class="px-2 py-2">
                <input
                  v-model="row.label"
                  type="text"
                  :dir="fieldDir(row.label)"
                  maxlength="40"
                  :aria-label="`תיאור שורה ${index + 1}`"
                  class="w-28 rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-start text-sm text-neutral-900 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-200"
                >
              </td>
              <td class="px-2 py-2">
                <select
                  v-model="row.dayType"
                  :aria-label="`סוג יום שורה ${index + 1}`"
                  class="rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-start text-sm text-neutral-900 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-200"
                >
                  <option value="regular">חול</option>
                  <option value="short">חול, יום מקוצר</option>
                  <option value="rest">מנוחה/חג</option>
                </select>
              </td>
              <td class="px-2 py-2">
                <input
                  v-model="row.start"
                  type="time"
                  dir="ltr"
                  :aria-label="`שעת כניסה שורה ${index + 1}`"
                  class="rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-start text-sm text-neutral-900 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-200"
                >
              </td>
              <td class="px-2 py-2">
                <input
                  v-model="row.end"
                  type="time"
                  dir="ltr"
                  :aria-label="`שעת יציאה שורה ${index + 1}`"
                  class="rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-start text-sm text-neutral-900 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-200"
                >
              </td>
              <td class="px-2 py-2">
                <input
                  v-model.number="row.breakMin"
                  type="number"
                  dir="ltr"
                  inputmode="numeric"
                  min="0"
                  step="5"
                  :aria-label="`הפסקה בדקות שורה ${index + 1}`"
                  class="w-16 rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-start text-sm text-neutral-900 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-200"
                >
              </td>
              <td class="px-2 py-2 font-semibold text-neutral-900 tabular-nums">
                {{ fmtHours(rowResults[index].netHours) }}
                <span
                  v-if="rowResults[index].otHours > 0"
                  class="block text-xs font-normal text-amber-700"
                ><bdi dir="ltr">+{{ fmtHours(rowResults[index].otHours) }}</bdi> נ'</span>
              </td>
              <td
                v-if="hasWage"
                class="px-2 py-2 font-semibold text-neutral-900 tabular-nums"
              >₪{{ fmtMoney(rowResults[index].pay) }}</td>
              <td class="px-2 py-2 text-center">
                <button
                  type="button"
                  :aria-label="`מחיקת שורה ${index + 1}`"
                  class="inline-flex h-8 w-8 items-center justify-center rounded-md text-neutral-500 t-fast hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                  :disabled="rows.length <= 1"
                  @click="removeRow(index)"
                >
                  <UIcon name="i-lucide-trash-2" class="h-4 w-4" aria-hidden="true" />
                </button>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="border-t-2 border-neutral-200 bg-brand-50/50">
              <td class="px-2 py-3 font-bold text-neutral-900" colspan="5">
                סך הכול: {{ rows.length }} ימים
              </td>
              <td class="px-2 py-3 font-bold text-brand-800 tabular-nums">{{ fmtHours(totals.netHours) }}</td>
              <td
                v-if="hasWage"
                class="px-2 py-3 font-bold text-brand-800 tabular-nums"
              >₪{{ fmtMoney(totals.pay) }}</td>
              <td class="px-2 py-3" />
            </tr>
          </tfoot>
        </table>
      </div>

      <!-- Totals summary -->
      <dl class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-live="polite">
        <div class="rounded-xl border border-brand-300 bg-brand-50 p-4">
          <dt class="text-xs font-semibold uppercase tracking-wider text-brand-700">סך שעות נטו</dt>
          <dd class="mt-1 text-xl font-bold text-brand-800">{{ fmtHours(totals.netHours) }}</dd>
          <dd class="mt-1 text-xs text-brand-700">{{ hoursToHM(totals.netHours) }} שעות</dd>
        </div>
        <div class="rounded-xl border border-neutral-200 bg-white p-4">
          <dt class="text-xs font-semibold uppercase tracking-wider text-neutral-500">מתוכן שעות נוספות</dt>
          <dd class="mt-1 text-xl font-bold text-neutral-900">{{ fmtHours(totals.otHours) }}</dd>
          <dd class="mt-1 text-xs text-neutral-500">{{ weeklyApplies ? '125% / 150%, יומי ושבועי' : '125% / 150%, יומי בלבד' }}</dd>
        </div>
        <div class="rounded-xl border border-neutral-200 bg-white p-4">
          <dt class="text-xs font-semibold uppercase tracking-wider text-neutral-500">שעות ערך לתשלום</dt>
          <dd class="mt-1 text-xl font-bold text-neutral-900">{{ fmtHours(totals.valueHours) }}</dd>
          <dd class="mt-1 text-xs text-neutral-500">משוקלל לפי התעריפים</dd>
        </div>
        <div
          v-if="hasWage"
          class="rounded-xl border border-neutral-200 bg-white p-4"
        >
          <dt class="text-xs font-semibold uppercase tracking-wider text-neutral-500">ערך שכר כולל</dt>
          <dd class="mt-1 text-xl font-bold text-neutral-900">₪{{ fmtMoney(totals.pay) }}</dd>
          <dd class="mt-1 text-xs text-neutral-500">לכל התקופה</dd>
        </div>
        <div
          v-else
          class="rounded-xl border border-dashed border-neutral-200 bg-neutral-50 p-4"
        >
          <dt class="text-xs font-semibold uppercase tracking-wider text-neutral-500">שכר כולל</dt>
          <dd class="mt-1 text-sm font-medium text-neutral-600">הזינו שכר לשעה למעלה</dd>
        </div>
      </dl>
      <p
        v-if="!weeklyApplies"
        role="note"
        class="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-900"
      >
        <UIcon name="i-lucide-info" class="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{{ overtimeScope }}</span>
      </p>

      <!-- Actions -->
      <div class="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-4 py-2.5 text-sm font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          @click="addRow"
        >
          <UIcon name="i-lucide-plus" class="h-4 w-4" aria-hidden="true" />
          הוספת יום
        </button>
        <button
          type="button"
          class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 t-fast hover:border-brand-300 hover:bg-brand-50/60"
          @click="downloadCsv"
        >
          <UIcon name="i-lucide-download" class="h-4 w-4" aria-hidden="true" />
          הורדת קובץ (CSV)
        </button>
        <button
          type="button"
          class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 t-fast hover:border-brand-300 hover:bg-brand-50/60"
          @click="printReport"
        >
          <UIcon name="i-lucide-printer" class="h-4 w-4" aria-hidden="true" />
          הדפסה / שמירה כ-PDF
        </button>
        <button
          type="button"
          class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-neutral-500 t-fast hover:bg-neutral-100 hover:text-neutral-700"
          @click="resetRows"
        >
          <UIcon name="i-lucide-rotate-ccw" class="h-4 w-4" aria-hidden="true" />
          איפוס
        </button>
      </div>
    </div>

    <!-- Notes / disclaimer -->
    <div class="mt-5 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
      <p class="text-sm font-semibold text-neutral-900">איך מחושבות השעות הנוספות:</p>
      <ul class="mt-2 space-y-1 text-sm text-neutral-700">
        <li>ספירת השעות היא <strong>נטו</strong>: הפסקת האוכל שהזנתם יורדת מהסכום.</li>
        <li>ביום חול: <strong>2 השעות הנוספות הראשונות 125%</strong>, ומהשעה השלישית והלאה <strong>150%</strong>.</li>
        <li>במנוחה שבועית או בחג המחשבון מחשב בסיס של 150% (סעיף 17, למנוחה השבועית), 175% לשתי השעות הנוספות הראשונות ו-200% מהשלישית.</li>
        <li v-if="stdDaySafe === 8.6">ביום שסימנתם כ"יום מקוצר", התקן הוא 7.6 שעות.</li>
        <li v-if="weeklyApplies">דוח של עד 7 שורות נחשב שבוע אחד: אחרי 42 שעות רגילות, כל שעה נוספת באותו שבוע נספרת כשעה נוספת, גם בלי חריגה יומית.</li>
        <li v-else-if="rows.length > 7">בדוח של יותר משבוע (יותר מ-7 שורות), המחשבון סופר רק שעות נוספות יומיות, ולא את החריגה מ-42 שעות בכל שבוע.</li>
        <li v-else>בתקן היום שבחרתם המחשבון סופר רק שעות נוספות יומיות, ויום מקוצר נספר כיום רגיל.</li>
      </ul>
      <p class="mt-2 text-xs leading-5 text-neutral-500">
        אומדן בלבד, לפי חוק שעות עבודה ומנוחה ולפי צו ההרחבה לשבוע של 42 שעות במגזר הפרטי.
        החוק לא חל על חלק מהעובדים, למשל בתפקידי הנהלה או בתפקידים שדורשים מידה מיוחדת של
        אמון אישי (סעיף 30). הסבר מפורט יש באתר
        <a
          href="https://www.kolzchut.org.il/he/%D7%92%D7%9E%D7%95%D7%9C_%D7%A2%D7%91%D7%95%D7%A8_%D7%A9%D7%A2%D7%95%D7%AA_%D7%A0%D7%95%D7%A1%D7%A4%D7%95%D7%AA"
          target="_blank"
          rel="noopener nofollow"
          class="text-brand-700 underline"
        >כל-זכות</a>
        ובאתר
        <a
          href="https://www.gov.il/he/departments/labor"
          target="_blank"
          rel="noopener nofollow"
          class="text-brand-700 underline"
        >משרד העבודה</a>. החישוב המחייב נעשה בתלוש השכר על ידי המעסיק.
      </p>
    </div>
  </div>
</template>

<script setup>
import { fieldDir } from '~/lib/bidi.js'

// מחשבון שעות עבודה ושעות נוספות: clock-in/out + break → net hours, OT tiers,
// value-hours and pay; plus a multi-day attendance report (timesheet) that sums
// hours and pay and exports to CSV / print. Companion to the work-log template.
//
// Israeli labour-law basis (verified vs kolzchut "גמול עבור שעות נוספות", 2026):
//   • Private-sector standard day = 8.6h (8h36m) net of break, 42h/week (5-day).
//   • Weekday OT: first 2 hours 125%, 3rd hour onward 150%.
//   • Weekly rest / holiday: base 150%, first 2 OT 175%, 3rd onward 200%.
//   • Counted on NET hours (breaks excluded); daily basis first, then weekly.
const STD_DAY_HOURS = 8.6
const OT_TIER1_HOURS = 2 // first 2 OT hours at the lower premium

// --- Shared inputs -----------------------------------------------------------
const hourlyWage = ref(null)
const stdDayHours = ref(STD_DAY_HOURS)
const employeeName = ref('')
const periodLabel = ref('')

const wageSafe = computed(() => {
  const n = Number(hourlyWage.value) || 0
  return n > 0 ? Math.min(n, 100000) : 0
})
const hasWage = computed(() => wageSafe.value > 0)
const stdDaySafe = computed(() => {
  const n = Number(stdDayHours.value) || STD_DAY_HOURS
  return Math.min(Math.max(n, 1), 12)
})

// --- Single-day inputs -------------------------------------------------------
// 08:00 to 18:00 with a 30-min break = 9.5h net → 8.6 regular + 0.9 OT@125% (a clear demo).
const dStart = ref('08:00')
const dEnd = ref('18:00')
const dBreak = ref(30)
const dDayType = ref('regular')

// --- Pure helpers ------------------------------------------------------------
function parseTime(value) {
  if (typeof value !== 'string') return null
  const m = value.match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

// Net worked minutes for one shift (supports a shift that crosses midnight).
function shiftNetMinutes(start, end, breakMin) {
  const s = parseTime(start)
  const e = parseTime(end)
  if (s === null || e === null) return 0
  let span = e - s
  if (span < 0) span += 24 * 60
  const net = span - (Math.max(0, Number(breakMin) || 0))
  return net > 0 ? net : 0
}

const round2 = value => Math.round((Number(value) || 0) * 100) / 100

// Split net hours into base / OT-tier-1 / OT-tier-2 with the correct rates for
// the day type, and compute weighted value-hours and (optional) pay.
// `regularCap` lowers the regular hours of a day below its standard: in a
// one-week timesheet, the hours beyond 42 regular hours in the week.
function computeShift(netHours, dayType, std, regularCap = Infinity) {
  const isRest = dayType === 'rest'
  const baseRate = isRest ? 1.5 : 1
  const rate1 = isRest ? 1.75 : 1.25
  const rate2 = isRest ? 2 : 1.5
  const regular = Math.max(0, Math.min(netHours, std, regularCap))
  const otHours = Math.max(0, netHours - regular)
  const ot1 = Math.min(otHours, OT_TIER1_HOURS)
  const ot2 = Math.max(0, otHours - OT_TIER1_HOURS)
  const valueHours = round2(regular * baseRate + ot1 * rate1 + ot2 * rate2)
  const pay = round2(valueHours * wageSafe.value)
  return {
    netHours: round2(netHours),
    regular: round2(regular),
    otHours: round2(otHours),
    ot1: round2(ot1),
    ot2: round2(ot2),
    baseRate,
    rate1,
    rate2,
    valueHours,
    pay,
  }
}

// --- Single-day result -------------------------------------------------------
const day = computed(() => {
  const netHours = shiftNetMinutes(dStart.value, dEnd.value, dBreak.value) / 60
  const r = computeShift(netHours, dDayType.value, stdDaySafe.value)
  let verdict
  if (netHours <= 0) {
    verdict = 'הזינו שעת כניסה ושעת יציאה תקינות כדי לחשב את שעות העבודה.'
  } else if (r.otHours <= 0) {
    verdict = `ביום זה נצברו ${fmtHours(r.netHours)} שעות עבודה נטו, כולן במסגרת התקן, בלי שעות נוספות.`
  } else {
    const payNote = hasWage.value ? ` ערך השכר ליום: כ-₪${fmtMoney(r.pay)}.` : ''
    verdict = `ביום זה נצברו ${fmtHours(r.netHours)} שעות נטו, מתוכן ${fmtHours(r.otHours)} שעות נוספות.${payNote}`
  }
  return { ...r, verdict }
})

// --- Timesheet rows ----------------------------------------------------------
let rowSeq = 0
const newRow = (label, start, end, breakMin, dayType) => ({
  id: `r${rowSeq++}`,
  label: label || '',
  start: start || '08:00',
  end: end || '17:00',
  breakMin: breakMin == null ? 30 : breakMin,
  dayType: dayType || 'regular',
})

const seedRows = () => [
  newRow('יום א׳', '08:00', '17:00', 30, 'regular'),
  newRow('יום ב׳', '08:00', '17:00', 30, 'regular'),
  newRow('יום ג׳', '08:00', '18:00', 30, 'regular'),
  newRow('יום ד׳', '08:00', '17:00', 30, 'regular'),
  newRow('יום ה׳', '08:00', '16:00', 30, 'regular'),
]

const rows = ref(seedRows())

// The short day of the private sector's 5-day week is 7.6 hours, and the
// other four days 8.6, which makes 42 hours (the 2017 extension order, read on
// Kol Zchut on 2026-11-04). The calculator knows no other week's split, so with
// another day standard the short day is an ordinary day and the week is not
// counted.
const SHORT_DAY_HOURS = Object.freeze({ 8.6: 7.6 })
const WEEK_REGULAR_HOURS = 42
const DAY_TYPE_LABELS = Object.freeze({ regular: 'חול', short: 'חול, יום מקוצר', rest: 'מנוחה/חג' })
const shortDaySafe = computed(() => SHORT_DAY_HOURS[stdDaySafe.value] ?? stdDaySafe.value)

// The 42-hour week applies to a timesheet of one week, with the 5-day week's
// day standard. Rows are not dated, so a longer sheet gets daily overtime
// only, and says so.
const weeklyApplies = computed(() => rows.value.length <= 7 && stdDaySafe.value in SHORT_DAY_HOURS)

// What the timesheet's overtime counts, shown next to its totals and printed
// under its table, so a daily-only count is not read as the whole answer.
const overtimeScope = computed(() => {
  if (weeklyApplies.value) return 'השעות הנוספות נספרו מעבר לתקן של כל יום, וגם מעבר ל-42 שעות רגילות בשבוע.'
  if (rows.value.length > 7) return 'בדוח הזה, של יותר משבוע, המחשבון סופר רק שעות נוספות יומיות. שעות מעבר ל-42 בשבוע לא נספרות כאן.'
  return 'בתקן היום שבחרתם המחשבון סופר רק שעות נוספות יומיות. שעות מעבר לתקן השבוע לא נספרות כאן.'
})

const rowResults = computed(() => {
  let weekRegular = 0
  return rows.value.map((row) => {
    const netHours = shiftNetMinutes(row.start, row.end, row.breakMin) / 60
    if (row.dayType === 'rest') return computeShift(netHours, row.dayType, stdDaySafe.value)
    const std = row.dayType === 'short' ? shortDaySafe.value : stdDaySafe.value
    if (!weeklyApplies.value) return computeShift(netHours, row.dayType, std)
    const result = computeShift(netHours, row.dayType, std, Math.max(0, WEEK_REGULAR_HOURS - weekRegular))
    weekRegular = round2(weekRegular + result.regular)
    return result
  })
})

const totals = computed(() =>
  rowResults.value.reduce(
    (acc, r) => ({
      netHours: round2(acc.netHours + r.netHours),
      otHours: round2(acc.otHours + r.otHours),
      valueHours: round2(acc.valueHours + r.valueHours),
      pay: round2(acc.pay + r.pay),
    }),
    { netHours: 0, otHours: 0, valueHours: 0, pay: 0 },
  ),
)

function addRow() {
  rows.value.push(newRow('', '08:00', '17:00', 30, 'regular'))
}
function removeRow(index) {
  if (rows.value.length > 1) rows.value.splice(index, 1)
}
function resetRows() {
  rows.value = seedRows()
  employeeName.value = ''
  periodLabel.value = ''
}

// --- Formatting (deterministic, no ICU / locale dependency) -----------------
function fmtHours(value) {
  const n = Math.round((Number(value) || 0) * 100) / 100
  if (n % 1 === 0) return String(n)
  return String(Number(n.toFixed(2)))
}
function fmtMoney(value) {
  return Math.round(Number(value) || 0)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}
function hoursToHM(value) {
  const totalMin = Math.round((Number(value) || 0) * 60)
  const hh = Math.floor(totalMin / 60)
  const mm = totalMin % 60
  return `${hh}:${String(mm).padStart(2, '0')}`
}
function pct(rate) {
  return `${Math.round((Number(rate) || 0) * 100)}%`
}

// --- Export: CSV + print -----------------------------------------------------
function escapeCsv(value) {
  const s = String(value ?? '')
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function buildCsvRows() {
  const header = ['יום / תיאור', 'סוג יום', 'כניסה', 'יציאה', 'הפסקה (דק׳)', 'שעות נטו', 'שעות נוספות', 'שעות ערך']
  if (hasWage.value) header.push('שכר (₪)')
  const lines = [header]
  rows.value.forEach((row, i) => {
    const r = rowResults.value[i]
    const line = [
      row.label || `יום ${i + 1}`,
      DAY_TYPE_LABELS[row.dayType] || DAY_TYPE_LABELS.regular,
      row.start,
      row.end,
      Math.max(0, Number(row.breakMin) || 0),
      fmtHours(r.netHours),
      fmtHours(r.otHours),
      fmtHours(r.valueHours),
    ]
    if (hasWage.value) line.push(fmtMoney(r.pay))
    lines.push(line)
  })
  const totalLine = ['סך הכול', '', '', '', '', fmtHours(totals.value.netHours), fmtHours(totals.value.otHours), fmtHours(totals.value.valueHours)]
  if (hasWage.value) totalLine.push(fmtMoney(totals.value.pay))
  lines.push(totalLine)
  return lines
}

function downloadCsv() {
  if (typeof window === 'undefined') return
  try {
    const csv = buildCsvRows().map(line => line.map(escapeCsv).join(',')).join('\r\n')
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' })
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'work-hours-report.csv'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.URL.revokeObjectURL(url)
  } catch {
    // ignore export errors
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function buildPrintHtml(autoPrint) {
  const wage = hasWage.value
  const headCells = ['יום / תיאור', 'סוג', 'כניסה', 'יציאה', 'הפסקה', 'שעות נטו', 'שעות נוספות']
  if (wage) headCells.push('שכר')
  const headHtml = headCells.map(c => `<th>${escapeHtml(c)}</th>`).join('')

  const bodyHtml = rows.value
    .map((row, i) => {
      const r = rowResults.value[i]
      const cells = [
        escapeHtml(row.label || `יום ${i + 1}`),
        DAY_TYPE_LABELS[row.dayType] || DAY_TYPE_LABELS.regular,
        escapeHtml(row.start),
        escapeHtml(row.end),
        `${Math.max(0, Number(row.breakMin) || 0)} דק׳`,
        fmtHours(r.netHours),
        r.otHours > 0 ? fmtHours(r.otHours) : '0',
      ]
      if (wage) cells.push(`₪${fmtMoney(r.pay)}`)
      return `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`
    })
    .join('')

  const totalCells = ['סך הכול', '', '', '', '', fmtHours(totals.value.netHours), fmtHours(totals.value.otHours)]
  if (wage) totalCells.push(`₪${fmtMoney(totals.value.pay)}`)
  const totalHtml = `<tr class="total">${totalCells.map(c => `<td>${c}</td>`).join('')}</tr>`

  const metaParts = []
  if (employeeName.value) metaParts.push(`עובד/ת: ${escapeHtml(employeeName.value)}`)
  if (periodLabel.value) metaParts.push(`תקופה: ${escapeHtml(periodLabel.value)}`)
  metaParts.push(`סה"כ ימים: ${rows.value.length}`)
  const metaHtml = metaParts.map(p => `<span>${p}</span>`).join('')
  const bodyOnload = autoPrint ? ' onload="window.focus();window.print();"' : ''

  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>דוח שעות עבודה${periodLabel.value ? ' - ' + escapeHtml(periodLabel.value) : ''}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: 'Rubik','Heebo','Assistant','Arial',sans-serif; color: #1f2937; background: #f3f4f6; line-height: 1.5; }
  .toolbar { background: #111827; color: #fff; padding: 12px 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 14px; }
  .toolbar button { background: #4f46e5; color: #fff; border: 0; border-radius: 8px; padding: 9px 16px; font: inherit; font-weight: 700; cursor: pointer; }
  .toolbar span { opacity: .85; }
  .doc { max-width: 820px; margin: 18px auto; background: #fff; padding: 28px 30px; box-shadow: 0 1px 8px rgba(0,0,0,.08); }
  h1 { font-size: 20px; font-weight: 800; color: #111827; margin: 0 0 4px; }
  .meta { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; color: #6b7280; margin-bottom: 14px; }
  .rule { height: 3px; background: #4f46e5; border-radius: 3px; margin: 10px 0 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  thead th { background: #f3f4f6; color: #4b5563; text-align: start; font-weight: 700; padding: 8px 9px; border-bottom: 2px solid #e5e7eb; }
  tbody td { padding: 8px 9px; border-bottom: 1px solid #eef0f3; }
  tr { page-break-inside: avoid; }
  .total td { border-top: 2px solid #e5e7eb; font-weight: 800; color: #111827; background: #eef2ff; }
  .scope { margin-top: 12px; font-size: 12px; color: #4b5563; }
  .footer { margin-top: 22px; border-top: 1px solid #eef0f3; padding-top: 10px; font-size: 11px; color: #9ca3af; text-align: center; }
  @media print {
    body { background: #fff; }
    .toolbar { display: none; }
    .doc { margin: 0; box-shadow: none; padding: 0; max-width: none; }
  }
</style>
</head>
<body${bodyOnload}>
  <div class="toolbar">
    <span>ההורדה היא דרך הדפסה: בחרו &quot;שמירה כ-PDF&quot; כיעד.</span>
    <button type="button" onclick="window.print()">הדפסה / שמירה כ-PDF</button>
  </div>
  <div class="doc">
    <h1>דוח שעות עבודה</h1>
    <div class="meta">${metaHtml}</div>
    <div class="rule"></div>
    <table>
      <thead><tr>${headHtml}</tr></thead>
      <tbody>${bodyHtml}${totalHtml}</tbody>
    </table>
    <p class="scope">${escapeHtml(overtimeScope.value)}</p>
    <div class="footer">דוח שעות עבודה זה הופק לצורך מעקב והמחשה בלבד ואינו תלוש שכר · נוצר בחינם ב-Formy</div>
  </div>
</body>
</html>`
}

function printReport() {
  if (typeof window === 'undefined') return
  const win = window.open('', '_blank', 'width=900,height=1200')
  if (win && win.document) {
    win.document.open()
    win.document.write(buildPrintHtml(true))
    win.document.close()
    return
  }
  // Popup blocked → fall back to a hidden iframe so the PDF still prints.
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
  iframe.onload = () => {
    try {
      iframe.contentWindow.focus()
      iframe.contentWindow.print()
    } catch {
      /* no-op */
    }
    setTimeout(() => iframe.remove(), 2000)
  }
  document.body.appendChild(iframe)
  iframe.srcdoc = buildPrintHtml(false)
}
</script>
