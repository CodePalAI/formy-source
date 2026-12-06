<template>
  <section
    id="price-quote-generator"
    dir="rtl"
    class="ph-no-capture scroll-mt-24 rounded-2xl border border-brand-100 bg-gradient-to-b from-brand-50/60 to-white p-5 shadow-sm sm:p-7"
    data-clarity-mask="true"
    aria-labelledby="price-quote-generator-heading"
  >
    <div>
      <p class="text-xs font-semibold uppercase tracking-wide text-brand-600">מחולל הצעת מחיר חינם</p>
      <h2 id="price-quote-generator-heading" class="mt-1 text-xl font-bold tracking-tight text-ink-950 sm:text-2xl">
        בניית הצעת מחיר: מלאו פרטים והורידו PDF ממותג
      </h2>
      <p class="mt-2 max-w-2xl text-sm leading-7 text-ink-600">
        מלאו את פרטי העסק, הלקוח והפריטים. הסכומים, ההנחה והמע״מ מחושבים אוטומטית, התצוגה המקדימה מתעדכנת בזמן אמת, ובלחיצה אחת פותחים חלון הדפסה לשמירת <span class="font-semibold">PDF מסודר</span> מוכן לשליחה. הכול רץ בדפדפן שלכם; שום פרט לא נשלח לשרת.
      </p>
    </div>

    <!-- Quick-start samples -->
    <div class="mt-5">
      <span class="block text-sm font-medium text-ink-700">התחלה מהירה מדוגמה</span>
      <div class="mt-2 flex flex-wrap gap-2" role="group" aria-label="דוגמאות הצעת מחיר">
        <button
          v-for="sample in samples"
          :key="sample.id"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-700 t-fast hover:border-brand-300 hover:bg-brand-50/60"
          @click="loadSample(sample.id)"
        >
          <UIcon :name="sample.icon" class="h-4 w-4 text-brand-600" aria-hidden="true" />
          {{ sample.label }}
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-transparent px-3 py-2 text-sm text-ink-500 t-fast hover:text-ink-800"
          @click="resetForm"
        >
          <UIcon name="i-lucide-eraser" class="h-4 w-4" aria-hidden="true" />
          ניקוי הטופס
        </button>
      </div>
    </div>

    <div class="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
      <!-- ============ FORM COLUMN ============ -->
      <div class="grid min-w-0 gap-5 [&>fieldset]:min-w-0">
        <!-- Provider details -->
        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-building-2" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            פרטי העסק שלכם
          </legend>
          <p class="mt-1 text-xs leading-5 text-ink-500">נשמר בדפדפן שלכם בלבד, כדי שלא תצטרכו למלא שוב בפעם הבאה.</p>

          <div class="mt-3 flex flex-wrap items-center gap-3">
            <div
              class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-ink-300 bg-surface-sunken/50"
            >
              <img v-if="provider.logo" :src="provider.logo" alt="לוגו העסק" class="h-full w-full object-contain">
              <UIcon name="i-lucide-image" class="h-6 w-6 text-ink-300" v-else aria-hidden="true" />
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <label class="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm font-medium text-ink-700 t-fast hover:border-brand-300 hover:bg-brand-50/60">
                <UIcon name="i-lucide-upload" class="h-4 w-4" aria-hidden="true" />
                {{ provider.logo ? 'החלפת לוגו' : 'העלאת לוגו' }}
                <input type="file" accept="image/*" class="sr-only" @change="onLogoChange">
              </label>
              <button
                v-if="provider.logo"
                type="button"
                class="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 py-2 text-sm text-ink-500 t-fast hover:text-rose-600"
                @click="provider.logo = ''"
              >
                <UIcon name="i-lucide-x" class="h-4 w-4" aria-hidden="true" />
                הסרה
              </button>
            </div>
          </div>
          <p v-if="logoError" class="mt-2 text-xs font-medium text-rose-600">{{ logoError }}</p>

          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            <label class="block sm:col-span-2">
              <span :class="labelClass">שם העסק / החברה</span>
              <input v-model="provider.name" type="text" :dir="fieldDir(provider.name)" maxlength="80" placeholder="לדוגמה: סטודיו לעיצוב בע״מ" :class="inputClass">
            </label>
            <label class="block">
              <span :class="labelClass">מספר עוסק / ח.פ</span>
              <input v-model="provider.businessId" type="text" dir="ltr" maxlength="20" inputmode="numeric" placeholder="לדוגמה: 514123456" :class="inputClass">
            </label>
            <label class="block">
              <span :class="labelClass">טלפון</span>
              <input v-model="provider.phone" type="tel" dir="ltr" maxlength="30" placeholder="03-1234567" :class="inputClass">
            </label>
            <label class="block">
              <span :class="labelClass">אימייל</span>
              <input v-model="provider.email" type="email" dir="ltr" maxlength="60" placeholder="hello@business.co.il" :class="inputClass">
            </label>
            <label class="block">
              <span :class="labelClass">כתובת</span>
              <input v-model="provider.address" type="text" :dir="fieldDir(provider.address)" maxlength="80" placeholder="רחוב הרצל 1, תל אביב" :class="inputClass">
            </label>
          </div>
        </fieldset>

        <!-- Customer details -->
        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-user-round" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            פרטי הלקוח
          </legend>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <label class="block">
              <span :class="labelClass">שם הלקוח</span>
              <input v-model="customer.name" type="text" :dir="fieldDir(customer.name)" maxlength="80" placeholder="לדוגמה: ישראל ישראלי" :class="inputClass">
            </label>
            <label class="block">
              <span :class="labelClass">חברה <span class="text-ink-500">(אופציונלי)</span></span>
              <input v-model="customer.company" type="text" :dir="fieldDir(customer.company)" maxlength="80" placeholder="שם החברה" :class="inputClass">
            </label>
            <label class="block">
              <span :class="labelClass">טלפון <span class="text-ink-500">(אופציונלי)</span></span>
              <input v-model="customer.phone" type="tel" dir="ltr" maxlength="30" placeholder="050-1234567" :class="inputClass">
            </label>
            <label class="block">
              <span :class="labelClass">אימייל <span class="text-ink-500">(אופציונלי)</span></span>
              <input v-model="customer.email" type="email" dir="ltr" maxlength="60" placeholder="client@email.co.il" :class="inputClass">
            </label>
          </div>
        </fieldset>

        <!-- Quote meta -->
        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-file-text" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            פרטי ההצעה
          </legend>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <label class="block sm:col-span-2">
              <span :class="labelClass">נושא ההצעה <span class="text-ink-500">(אופציונלי)</span></span>
              <input v-model="quoteSubject" type="text" :dir="fieldDir(quoteSubject)" maxlength="90" placeholder="לדוגמה: בניית אתר תדמית" :class="inputClass">
            </label>
            <label class="block">
              <span :class="labelClass">מספר הצעה</span>
              <input v-model="quoteNumber" type="text" dir="ltr" maxlength="20" placeholder="1001" :class="inputClass">
            </label>
            <label class="block">
              <span :class="labelClass">תאריך ההצעה</span>
              <input v-model="quoteDate" type="date" dir="ltr" :class="inputClass">
            </label>
            <label class="block sm:col-span-2">
              <span :class="labelClass">בתוקף עד</span>
              <input v-model="validUntil" type="date" dir="ltr" :class="inputClass">
            </label>
          </div>
        </fieldset>

        <!-- Line items -->
        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-list" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            פריטי ההצעה
          </legend>

          <ul class="mt-3 grid gap-3">
            <li
              v-for="(item, index) in items"
              :key="item.id"
              class="rounded-xl border border-ink-200 bg-surface-sunken/30 p-3"
            >
              <div class="flex items-start gap-2">
                <span class="mt-2 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">{{ index + 1 }}</span>
                <label class="block min-w-0 flex-1">
                  <span class="sr-only">תיאור הפריט {{ index + 1 }}</span>
                  <input v-model="item.description" type="text" :dir="fieldDir(item.description)" maxlength="120" placeholder="תיאור המוצר או השירות" :class="inputClass">
                </label>
                <button
                  type="button"
                  class="mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-500 t-fast hover:bg-rose-50 hover:text-rose-600"
                  :aria-label="`הסרת פריט ${index + 1}`"
                  @click="removeItem(index)"
                >
                  <UIcon name="i-lucide-trash-2" class="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:ps-8">
                <label class="block">
                  <span :class="smallLabelClass">כמות</span>
                  <input v-model="item.quantity" type="number" dir="ltr" min="0" step="0.01" inputmode="decimal" :class="numInputClass">
                </label>
                <label class="block">
                  <span :class="smallLabelClass">מחיר ליחידה</span>
                  <input v-model="item.unitPrice" type="number" dir="ltr" min="0" step="0.01" inputmode="decimal" :class="numInputClass">
                </label>
                <div class="col-span-2 block sm:col-span-1">
                  <span :class="smallLabelClass">סה״כ שורה</span>
                  <output class="flex min-h-10 items-center rounded-lg bg-white px-3 text-sm font-semibold text-ink-900 ring-1 ring-ink-100">{{ formatILS(lineTotal(item)) }}</output>
                </div>
              </div>
            </li>
          </ul>

          <button
            type="button"
            class="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg border border-dashed border-brand-300 bg-brand-50/40 px-4 py-2 text-sm font-semibold text-brand-700 t-fast hover:bg-brand-50"
            @click="addItem"
          >
            <UIcon name="i-lucide-plus" class="h-4 w-4" aria-hidden="true" />
            הוספת פריט
          </button>
        </fieldset>

        <!-- Discount + VAT -->
        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-percent" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            הנחה ומע״מ
          </legend>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <div class="block">
              <span :class="labelClass">הנחה <span class="text-ink-500">(אופציונלי)</span></span>
              <div class="flex gap-2">
                <input v-model="discountValue" type="number" dir="ltr" min="0" step="0.01" inputmode="decimal" aria-label="סכום או אחוז ההנחה" :class="[numInputClass, 'flex-1']">
                <div class="inline-flex shrink-0 overflow-hidden rounded-lg border border-ink-200" role="group" aria-label="סוג הנחה">
                  <button type="button" :class="toggleClass(discountType === 'amount')" @click="discountType = 'amount'">₪</button>
                  <button type="button" :class="toggleClass(discountType === 'percent')" @click="discountType = 'percent'">%</button>
                </div>
              </div>
            </div>
            <div class="block">
              <span :class="labelClass">מע״מ</span>
              <div class="flex flex-wrap items-center gap-3">
                <label class="inline-flex cursor-pointer items-center gap-2">
                  <input v-model="vatEnabled" type="checkbox" class="h-4 w-4 rounded border-ink-300 text-brand-600 focus:ring-brand-200">
                  <span class="text-sm text-ink-700">חייב במע״מ</span>
                </label>
                <label class="inline-flex items-center gap-1.5">
                  <input
                    v-model="vatRate"
                    type="number"
                    dir="ltr"
                    min="0"
                    max="100"
                    step="0.1"
                    inputmode="decimal"
                    aria-label="שיעור המע״מ באחוזים"
                    :disabled="!vatEnabled"
                    class="w-16 rounded-lg border border-ink-200 bg-white px-2 py-2 text-center text-sm text-ink-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 disabled:bg-ink-50 disabled:text-ink-400"
                  >
                  <span class="text-sm text-ink-500">%</span>
                </label>
                <div v-if="vatEnabled" class="inline-flex overflow-hidden rounded-lg border border-ink-200" role="group" aria-label="שיעור מוכן">
                  <button type="button" :class="[toggleClass(rateIs(VAT_RATE_PERCENT)), 'min-h-9']" :aria-pressed="rateIs(VAT_RATE_PERCENT)" @click="vatRate = VAT_RATE_PERCENT">{{ VAT_RATE_PERCENT }}%</button>
                  <button type="button" :class="[toggleClass(rateIs(0)), 'min-h-9']" :aria-pressed="rateIs(0)" @click="vatRate = 0">0%</button>
                </div>
              </div>
              <div v-if="vatEnabled" class="mt-3">
                <span :class="smallLabelClass">המחירים שהזנתם</span>
                <div class="inline-flex overflow-hidden rounded-lg border border-ink-200" role="group" aria-label="המחירים שהזנתם">
                  <button type="button" :class="[toggleClass(!pricesIncludeVat), 'min-h-9']" :aria-pressed="!pricesIncludeVat" @click="pricesIncludeVat = false">לפני מע״מ</button>
                  <button type="button" :class="[toggleClass(pricesIncludeVat), 'min-h-9']" :aria-pressed="pricesIncludeVat" @click="pricesIncludeVat = true">כוללים מע״מ</button>
                </div>
              </div>
              <p v-if="vatEnabled" class="mt-2 text-xs leading-5 text-ink-500">
                {{ pricesIncludeVat ? 'המע״מ מחולץ מתוך המחירים שהזנתם, אחרי ההנחה.' : 'המע״מ מתווסף על המחירים שהזנתם, אחרי ההנחה.' }}
                <template v-if="rateIs(0)">שיעור אפס חל רק על העסקאות שבסעיף 30 לחוק, כמו יצוא טובין, או שירות לתושב חוץ (עם חריגים).</template>
                <template v-else>שיעור המע״מ הוא 18%, החל מ-1 בינואר 2025. לפי סעיף 2 לחוק מס ערך מוסף, השיעור נקבע בצו של שר האוצר.</template>
                <a :href="VAT_LAW_URL" target="_blank" rel="noopener" class="font-medium text-brand-700 underline">החוק בוויקיטקסט</a>
                (נוסח לא רשמי, נקרא ב-{{ VAT_LAW_READ_ON }})
              </p>
              <p v-else class="mt-1.5 text-xs leading-5 text-ink-500">
                עוסק פטור אינו גובה מע״מ, וההצעה תוצג בלי מע״מ.
              </p>
            </div>
          </div>
        </fieldset>

        <!-- Terms + notes -->
        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-notebook-pen" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            תנאים והערות
          </legend>
          <div class="mt-3 grid gap-3">
            <label class="block">
              <span :class="labelClass">תנאי תשלום <span class="text-ink-500">(אופציונלי)</span></span>
              <input v-model="paymentTerms" type="text" :dir="fieldDir(paymentTerms)" maxlength="120" placeholder="לדוגמה: שוטף + 30, או 50% מקדמה והיתרה במסירה" :class="inputClass">
            </label>
            <label class="block">
              <span :class="labelClass">הערות ותנאים כלליים <span class="text-ink-500">(אופציונלי)</span></span>
              <textarea v-model="notes" :dir="fieldDir(notes)" rows="3" maxlength="600" placeholder="לדוגמה: המחירים אינם כוללים הובדות נוספות שלא צוינו; ההצעה כפופה לאישור זמינות." :class="[inputClass, 'resize-y']" />
            </label>
            <label class="inline-flex cursor-pointer items-center gap-2">
              <input v-model="showSignature" type="checkbox" class="h-4 w-4 rounded border-ink-300 text-brand-600 focus:ring-brand-200">
              <span class="text-sm text-ink-700">הוספת מקום לחתימת הצדדים בתחתית ההצעה</span>
            </label>
          </div>
        </fieldset>
      </div>

      <!-- ============ PREVIEW COLUMN ============ -->
      <div ref="previewColumn" class="min-w-0 lg:sticky lg:top-24 lg:self-start" :style="stickyTop === null ? undefined : { top: `${stickyTop}px` }">
        <div class="flex items-center justify-between gap-2">
          <span class="text-sm font-semibold text-ink-700">תצוגה מקדימה</span>
          <span class="text-xs text-ink-500">כך תיראה ההצעה ב-PDF</span>
        </div>

        <!-- Document preview -->
        <div class="mt-2 overflow-hidden rounded-xl border border-ink-200 bg-white shadow-pop">
          <div class="max-h-[640px] overflow-y-auto p-5 sm:p-6" aria-label="תצוגה מקדימה של הצעת המחיר">
            <!-- header -->
            <div class="flex items-start justify-between gap-4">
              <div class="min-w-0">
                <img v-if="provider.logo" :src="provider.logo" alt="" class="mb-2 h-12 w-auto max-w-[150px] object-contain">
                <p class="truncate text-lg font-bold text-ink-950">{{ provider.name || 'שם העסק שלכם' }}</p>
                <p v-if="provider.businessId" class="text-xs text-ink-500">עוסק / ח.פ {{ provider.businessId }}</p>
                <p v-if="provider.address" class="text-xs text-ink-500">{{ provider.address }}</p>
                <p v-if="provider.phone || provider.email" class="text-xs text-ink-500">
                  <span v-if="provider.phone">{{ provider.phone }}</span>
                  <span v-if="provider.phone && provider.email"> · </span>
                  <span v-if="provider.email">{{ provider.email }}</span>
                </p>
              </div>
              <div class="shrink-0 rounded-lg bg-brand-50 px-3 py-2 text-end ring-1 ring-brand-100">
                <p class="text-base font-extrabold text-brand-800">{{ quoteTitle }}</p>
                <p v-if="quoteNumber" class="mt-0.5 text-xs text-ink-600">מס׳ {{ quoteNumber }}</p>
                <p v-if="quoteDate" class="text-xs text-ink-600">תאריך: {{ formatDateHe(quoteDate) }}</p>
                <p v-if="validUntil" class="text-xs text-ink-600">בתוקף עד: {{ formatDateHe(validUntil) }}</p>
              </div>
            </div>

            <div class="my-3 h-0.5 rounded bg-brand-600/80" />

            <!-- customer -->
            <div class="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span class="font-semibold text-ink-700">לכבוד:</span>
              <span class="text-ink-900">{{ customer.name || 'שם הלקוח' }}</span>
              <span v-if="customer.company" class="text-ink-500">· {{ customer.company }}</span>
            </div>
            <p v-if="customer.phone || customer.email" class="text-xs text-ink-500">
              <span v-if="customer.phone">{{ customer.phone }}</span>
              <span v-if="customer.phone && customer.email"> · </span>
              <span v-if="customer.email">{{ customer.email }}</span>
            </p>
            <p v-if="quoteSubject" class="mt-2 text-sm font-semibold text-ink-800">נושא: {{ quoteSubject }}</p>

            <!-- items table -->
            <table class="mt-3 w-full border-collapse text-start text-xs sm:text-sm">
              <thead>
                <tr class="bg-surface-sunken/70 text-ink-600">
                  <th class="border-b border-ink-200 px-2 py-2 text-start font-semibold">#</th>
                  <th class="border-b border-ink-200 px-2 py-2 text-start font-semibold">תיאור</th>
                  <th class="border-b border-ink-200 px-2 py-2 text-start font-semibold">כמות</th>
                  <th class="border-b border-ink-200 px-2 py-2 text-start font-semibold">{{ pricesIncludedVat ? 'מחיר כולל מע״מ' : 'מחיר' }}</th>
                  <th class="border-b border-ink-200 px-2 py-2 text-start font-semibold">סה״כ</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, i) in previewRows" :key="i" class="text-ink-800">
                  <td class="border-b border-ink-100 px-2 py-2 align-top text-ink-500">{{ i + 1 }}</td>
                  <td class="border-b border-ink-100 px-2 py-2 align-top">{{ row.description }}</td>
                  <td class="border-b border-ink-100 px-2 py-2 align-top tabular-nums">{{ formatQty(row.quantity) }}</td>
                  <td class="border-b border-ink-100 px-2 py-2 align-top tabular-nums">{{ formatILS(row.unitPrice) }}</td>
                  <td class="border-b border-ink-100 px-2 py-2 align-top font-medium tabular-nums">{{ formatILS(row.total) }}</td>
                </tr>
                <tr v-if="!previewRows.length">
                  <td colspan="5" class="px-2 py-6 text-center text-ink-500">הוסיפו פריט כדי לראות אותו כאן…</td>
                </tr>
              </tbody>
            </table>

            <!-- totals -->
            <div class="mt-3 flex justify-start">
              <dl class="w-full max-w-[240px] space-y-1 text-sm">
                <div class="flex items-center justify-between">
                  <dt class="text-ink-600">{{ pricesIncludedVat ? 'סכום ביניים כולל מע״מ' : 'סכום ביניים' }}</dt>
                  <dd class="font-medium tabular-nums text-ink-900">{{ formatILS(subtotal) }}</dd>
                </div>
                <div v-if="discountAmount > 0" class="flex items-center justify-between text-emerald-700">
                  <dt>הנחה</dt>
                  <dd class="tabular-nums"><bdi dir="ltr">-{{ formatILS(discountAmount) }}</bdi></dd>
                </div>
                <div v-if="pricesIncludedVat" class="flex items-center justify-between">
                  <dt class="text-ink-600">לפני מע״מ</dt>
                  <dd class="tabular-nums text-ink-900">{{ formatILS(netBeforeVat) }}</dd>
                </div>
                <div v-if="vatEnabled" class="flex items-center justify-between">
                  <dt class="text-ink-600">מע״מ {{ formatRate(vatRate) }}%</dt>
                  <dd class="tabular-nums text-ink-900">{{ formatILS(vatAmount) }}</dd>
                </div>
                <div class="mt-1 flex items-center justify-between border-t border-ink-200 pt-2 text-base">
                  <dt class="font-bold text-ink-950">סך הכול {{ vatEnabled ? 'כולל מע״מ' : '' }}</dt>
                  <dd class="font-extrabold tabular-nums text-brand-800">{{ formatILS(grandTotal) }}</dd>
                </div>
                <dd v-if="!vatEnabled" class="text-end text-[11px] text-ink-500">המחיר אינו כולל מע״מ (עוסק פטור)</dd>
              </dl>
            </div>

            <!-- terms -->
            <div v-if="paymentTerms || notes" class="mt-3 border-t border-ink-100 pt-2 text-xs leading-5 text-ink-600">
              <p v-if="paymentTerms"><span class="font-semibold text-ink-700">תנאי תשלום:</span> {{ paymentTerms }}</p>
              <p v-if="notes" class="mt-1 whitespace-pre-line">{{ notes }}</p>
            </div>

            <!-- signature -->
            <div v-if="showSignature" class="mt-5 grid grid-cols-2 gap-4 text-xs text-ink-500">
              <div>
                <div class="h-8 border-b border-ink-300" />
                <p class="mt-1">חתימת נותן השירות</p>
              </div>
              <div>
                <div class="h-8 border-b border-ink-300" />
                <p class="mt-1">חתימת הלקוח (לאישור ההצעה)</p>
              </div>
            </div>
          </div>
        </div>

        <!-- Actions -->
        <div class="mt-4 grid gap-2">
          <p v-if="printError" role="alert" class="text-sm text-red-700">{{ printError }}</p>
          <button
            type="button"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="!hasItems"
            @click="printQuote"
          >
            <UIcon name="i-lucide-download" class="h-5 w-5" aria-hidden="true" />
            הורדה / הדפסה כ-PDF
          </button>
          <p v-if="!hasItems" class="text-center text-xs text-ink-500">הוסיפו לפחות פריט אחד עם מחיר כדי להוריד את ההצעה.</p>
          <p class="text-center text-[11px] leading-5 text-ink-500">
            ההורדה נפתחת בחלון הדפסה. בחרו "שמירה כ-PDF" כיעד ההדפסה. הצעת מחיר אינה חשבונית או מסמך חשבונאי.
          </p>
        </div>
        <slot name="next-step" />
      </div>
    </div>
  </section>
</template>

<script setup>
import { useEventListener, useResizeObserver, useStorage } from '@vueuse/core'
import { printLocalDocument } from '~/lib/browser/print-document.js'
import { fieldDir } from '~/lib/bidi.js'
import { VAT_RATE_PERCENT, vatBreakdown } from '~/lib/vat.js'

// חוק מס ערך מוסף on Wikisource, an unofficial consolidated text, read at revision 3023702 on
// 21.11.2026: section 2 (the rate is set by order) and section 30 (zero rate). The page cites
// the same revision (pages/tools/price-quote-generator.vue), and both link it.
const VAT_LAW_URL = 'https://he.wikisource.org/w/index.php?title=%D7%97%D7%95%D7%A7_%D7%9E%D7%A1_%D7%A2%D7%A8%D7%9A_%D7%9E%D7%95%D7%A1%D7%A3&oldid=3023702'
const VAT_LAW_READ_ON = '21.11.2026'

const emit = defineEmits(['result-ready', 'print-requested', 'action-failed'])

// The preview column sticks below the header on wide screens. Once it is taller than the
// viewport (a long quote, or the optional next step a page adds under the actions), a
// fixed top would leave its bottom, the print action included, unreachable until the
// form column ends, so the column sticks by its bottom edge instead.
const STICKY_TOP_PX = 96
const STICKY_BOTTOM_GAP_PX = 16
const previewColumn = ref(null)
const stickyTop = ref(null)
const fitStickyColumn = () => {
  const column = previewColumn.value
  if (!column) return
  const room = window.innerHeight - STICKY_BOTTOM_GAP_PX - column.offsetHeight
  stickyTop.value = room < STICKY_TOP_PX ? Math.round(room) : null
}
useResizeObserver(previewColumn, fitStickyColumn)
useEventListener('resize', fitStickyColumn, { passive: true })
const printError = ref('')
let stopPrint = null
onBeforeUnmount(() => stopPrint?.())

// pages/tools/price-quote-generator.vue renders this component WITHOUT <ClientOnly>,
// so the first render has to be deterministic: no browser API, no `new Date()` and no
// locale/ICU formatting outside an event handler or onMounted, or SSR and hydration
// diverge. Anything user- or clock-specific (the saved business profile, today's date)
// is filled in after mount instead.
const labelClass = 'mb-1 block text-sm font-medium text-ink-700'
const smallLabelClass = 'mb-1 block text-xs font-medium text-ink-600'
const inputClass = 'min-w-0 w-full rounded-lg border border-ink-200 bg-white px-3.5 py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100'
const numInputClass = 'min-w-0 w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100'

const toggleClass = (active) => [
  'min-w-9 px-3 text-sm font-semibold t-fast',
  active ? 'bg-brand-gradient-strong text-white' : 'bg-white text-ink-600 hover:bg-ink-50',
]

// --- Persisted business profile (browser-only) -------------------------------
// `initOnMounted` keeps the first client render identical to the server render for a
// returning visitor; the saved profile is read from localStorage right after mount.
const provider = useStorage(
  'formy-price-quote-provider-v1',
  { name: '', businessId: '', address: '', phone: '', email: '', logo: '' },
  undefined,
  { mergeDefaults: true, initOnMounted: true },
)

// --- Quote state -------------------------------------------------------------
const quoteTitle = ref('הצעת מחיר')
const quoteSubject = ref('')
const quoteNumber = ref('1001')

const toISODate = (date) => {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
// The server's clock and time zone are not the visitor's, and the SSR HTML is cached
// (`swr` route rules), so today's date is filled in on the client after hydration.
const quoteDate = ref('')
const validUntil = ref('')

onMounted(() => {
  const today = new Date()
  if (!quoteDate.value) quoteDate.value = toISODate(today)
  // Fourteen calendar days, not 14 × 24 hours: across a daylight-saving
  // change the latter lands an hour off midnight, on the 13th or 15th day.
  const until = new Date(today)
  until.setDate(until.getDate() + 14)
  if (!validUntil.value) validUntil.value = toISODate(until)
})

const customer = reactive({ name: '', company: '', phone: '', email: '' })

let itemSeq = 0
const newItem = (description = '', quantity = 1, unitPrice = 0) => ({ id: ++itemSeq, description, quantity, unitPrice })
const items = ref([newItem(), newItem(), newItem()])

const discountValue = ref(0)
const discountType = ref('amount')
const vatEnabled = ref(true)
const vatRate = ref(VAT_RATE_PERCENT)
const pricesIncludeVat = ref(false)
const paymentTerms = ref('')
const notes = ref('')
const showSignature = ref(true)
const logoError = ref('')

// --- Calculations ------------------------------------------------------------
const lineTotal = (item) => (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)
const subtotal = computed(() => items.value.reduce((sum, item) => sum + lineTotal(item), 0))
const discountAmount = computed(() => {
  const value = Number(discountValue.value) || 0
  if (value <= 0) return 0
  const amount = discountType.value === 'percent' ? subtotal.value * (value / 100) : value
  return Math.min(Math.max(amount, 0), subtotal.value)
})
const afterDiscount = computed(() => Math.max(subtotal.value - discountAmount.value, 0))
// With "prices include VAT" the amounts entered are gross, so the VAT is extracted from
// them rather than added on top.
const pricesIncludedVat = computed(() => vatEnabled.value && pricesIncludeVat.value)
const vatParts = computed(() =>
  vatEnabled.value
    ? vatBreakdown(afterDiscount.value, vatRate.value, { pricesIncludeVat: pricesIncludeVat.value })
    : { net: afterDiscount.value, vat: 0, total: afterDiscount.value },
)
const netBeforeVat = computed(() => vatParts.value.net)
const vatAmount = computed(() => vatParts.value.vat)
const grandTotal = computed(() => vatParts.value.total)
const rateIs = (value) => Number(vatRate.value) === value

const previewRows = computed(() =>
  items.value
    .map((item) => ({
      description: item.description.trim(),
      quantity: Number(item.quantity) || 0,
      unitPrice: Number(item.unitPrice) || 0,
      total: lineTotal(item),
    }))
    .filter((row) => row.description || row.total > 0),
)
const hasItems = computed(() => previewRows.value.length > 0)

// --- Formatting --------------------------------------------------------------
// Deterministic thousands separator (avoids SSR/client ICU differences).
const groupThousands = (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const fmtFixed2 = (value) => {
  const n = Number(value) || 0
  const [whole, frac] = Math.abs(n).toFixed(2).split('.')
  return `${n < 0 ? '-' : ''}${groupThousands(whole)}.${frac}`
}
const fmtUpTo2 = (value) => {
  const n = Number(value) || 0
  const [whole, frac] = Math.abs(n).toFixed(2).split('.')
  const trimmed = frac.replace(/0+$/, '')
  return `${n < 0 ? '-' : ''}${groupThousands(whole)}${trimmed ? `.${trimmed}` : ''}`
}
const formatILS = (value) => '₪' + fmtFixed2(value)
const formatQty = (value) => fmtUpTo2(value)
const formatRate = (value) => fmtUpTo2(value)
const formatDateHe = (iso) => {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  if (!y || !m || !d) return ''
  return `${d}/${m}/${y}`
}

// --- Items ops ---------------------------------------------------------------
const addItem = () => items.value.push(newItem())
const removeItem = (index) => {
  if (items.value.length > 1) {
    items.value.splice(index, 1)
  } else {
    items.value.splice(0, 1, newItem())
  }
}

// --- Samples (Israeli) -------------------------------------------------------
const samples = [
  {
    id: 'service',
    label: 'שירות / פרילנסר',
    icon: 'i-lucide:laptop',
    subject: 'בניית אתר תדמית לעסק',
    customer: 'ישראל ישראלי',
    terms: '50% מקדמה עם אישור ההצעה, היתרה במסירה.',
    items: [
      ['בניית אתר תדמית (עד 5 עמודים)', 1, 6500],
      ['עיצוב לוגו וזהות חזותית', 1, 1200],
      ['אחסון ותחזוקה לשנה', 1, 1800],
    ],
  },
  {
    id: 'renovation',
    label: 'שיפוץ / קבלן',
    icon: 'i-lucide:hammer',
    subject: 'שיפוץ דירת 3 חדרים',
    customer: 'משפחת כהן',
    terms: 'תשלום לפי שלבים: מקדמה, אמצע עבודה וסיום.',
    items: [
      ['צביעת הדירה (3 חדרים + סלון)', 1, 4500],
      ['החלפת ריצוף בסלון (למ״ר)', 25, 180],
      ['עבודות חשמל ונקודות תאורה', 1, 2200],
    ],
  },
  {
    id: 'products',
    label: 'מכירת מוצרים',
    icon: 'i-lucide:package',
    subject: 'הזמנת ציוד משרדי',
    customer: 'חברת אלפא בע״מ',
    terms: 'אספקה תוך 14 ימי עסקים ממועד אישור ההצעה.',
    items: [
      ['כיסא משרדי ארגונומי', 4, 790],
      ['שולחן עבודה מתכוונן', 2, 1450],
      ['הובלה והרכבה', 1, 350],
    ],
  },
]
const loadSample = (id) => {
  const sample = samples.find((item) => item.id === id)
  if (!sample) return
  quoteSubject.value = sample.subject
  if (!customer.name) customer.name = sample.customer
  paymentTerms.value = sample.terms
  items.value = sample.items.map(([description, quantity, unitPrice]) => newItem(description, quantity, unitPrice))
}

const resetForm = () => {
  quoteSubject.value = ''
  customer.name = ''
  customer.company = ''
  customer.phone = ''
  customer.email = ''
  items.value = [newItem(), newItem(), newItem()]
  discountValue.value = 0
  discountType.value = 'amount'
  paymentTerms.value = ''
  notes.value = ''
}

// --- Logo upload -------------------------------------------------------------
const onLogoChange = (event) => {
  logoError.value = ''
  const file = event.target.files && event.target.files[0]
  if (!file) return
  if (!file.type.startsWith('image/')) {
    logoError.value = 'יש לבחור קובץ תמונה.'
    return
  }
  if (file.size > 2 * 1024 * 1024) {
    logoError.value = 'הקובץ גדול מ-2MB. בחרו תמונה קטנה יותר.'
    return
  }
  const reader = new FileReader()
  reader.onload = () => { provider.value.logo = String(reader.result || '') }
  reader.readAsDataURL(file)
  event.target.value = ''
}

// --- Print / PDF -------------------------------------------------------------
const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
const escapeMultiline = (value) => escapeHtml(value).replace(/\n/g, '<br>')

const buildPrintHtml = ({ autoPrint }) => {
  const accent = '#1e4fd0'
  const rowsHtml = previewRows.value
    .map(
      (row, index) => `<tr>
        <td class="c-idx">${index + 1}</td>
        <td class="c-desc">${escapeHtml(row.description)}</td>
        <td class="c-num">${formatQty(row.quantity)}</td>
        <td class="c-num">${formatILS(row.unitPrice)}</td>
        <td class="c-num c-strong">${formatILS(row.total)}</td>
      </tr>`,
    )
    .join('')

  const totalsHtml = [
    `<div class="t-row"><span>${pricesIncludedVat.value ? 'סכום ביניים כולל מע״מ' : 'סכום ביניים'}</span><span>${formatILS(subtotal.value)}</span></div>`,
    discountAmount.value > 0 ? `<div class="t-row t-disc"><span>הנחה</span><span><bdi dir="ltr">-${formatILS(discountAmount.value)}</bdi></span></div>` : '',
    pricesIncludedVat.value ? `<div class="t-row"><span>לפני מע״מ</span><span>${formatILS(netBeforeVat.value)}</span></div>` : '',
    vatEnabled.value ? `<div class="t-row"><span>מע״מ ${formatRate(vatRate.value)}%</span><span>${formatILS(vatAmount.value)}</span></div>` : '',
    `<div class="t-row t-total"><span>סך הכול ${vatEnabled.value ? 'כולל מע״מ' : ''}</span><span>${formatILS(grandTotal.value)}</span></div>`,
    !vatEnabled.value ? '<div class="t-note">המחיר אינו כולל מע״מ (עוסק פטור)</div>' : '',
  ]
    .filter(Boolean)
    .join('')

  const logoHtml = provider.value.logo ? `<img class="logo" src="${provider.value.logo}" alt="">` : ''
  const providerContact = [provider.value.phone, provider.value.email].filter(Boolean).map(escapeHtml).join(' · ')
  const customerContact = [customer.phone, customer.email].filter(Boolean).map(escapeHtml).join(' · ')

  const termsHtml =
    paymentTerms.value || notes.value
      ? `<div class="terms">
          ${paymentTerms.value ? `<p><strong>תנאי תשלום:</strong> ${escapeHtml(paymentTerms.value)}</p>` : ''}
          ${notes.value ? `<p>${escapeMultiline(notes.value)}</p>` : ''}
        </div>`
      : ''

  const signatureHtml = showSignature.value
    ? `<div class="sign">
        <div class="sign-col"><div class="sign-line"></div><span>חתימת נותן השירות</span></div>
        <div class="sign-col"><div class="sign-line"></div><span>חתימת הלקוח (לאישור ההצעה)</span></div>
      </div>`
    : ''

  const validityHtml = validUntil.value ? `<div>בתוקף עד: ${escapeHtml(formatDateHe(validUntil.value))}</div>` : ''
  const subjectHtml = quoteSubject.value ? `<p class="subject">נושא: ${escapeHtml(quoteSubject.value)}</p>` : ''
  const bodyOnload = autoPrint ? ' onload="window.focus();window.print();"' : ''

  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(quoteTitle.value)} ${escapeHtml(quoteNumber.value)} - ${escapeHtml(provider.value.name || 'הצעת מחיר')}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: 'Rubik','Heebo','Assistant','Arial',sans-serif; color: #1f2937; background: #f3f4f6; line-height: 1.5; }
  .toolbar { background: #111827; color: #fff; padding: 12px 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 14px; }
  .toolbar button { background: ${accent}; color: #fff; border: 0; border-radius: 8px; padding: 9px 16px; font: inherit; font-weight: 700; cursor: pointer; }
  .toolbar span { opacity: .85; }
  .doc { max-width: 820px; margin: 18px auto; background: #fff; padding: 30px 34px; box-shadow: 0 1px 8px rgba(0,0,0,.08); }
  .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; }
  .logo { max-height: 64px; max-width: 180px; object-fit: contain; margin-bottom: 8px; display: block; }
  .biz-name { font-size: 19px; font-weight: 800; color: #111827; }
  .biz-meta { font-size: 12px; color: #6b7280; margin-top: 2px; }
  .meta-box { text-align: start; background: #eef2ff; border: 1px solid #e0e7ff; border-radius: 10px; padding: 12px 16px; min-width: 170px; }
  .meta-box .q-title { font-size: 18px; font-weight: 800; color: ${accent}; }
  .meta-box div { font-size: 12px; color: #4b5563; margin-top: 3px; }
  .rule { height: 3px; background: ${accent}; border-radius: 3px; margin: 16px 0; }
  .party { font-size: 14px; }
  .party strong { color: #374151; }
  .party-meta { font-size: 12px; color: #6b7280; margin-top: 2px; }
  .subject { font-size: 14px; font-weight: 700; color: #1f2937; margin-top: 10px; }
  table.items { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 13px; }
  table.items thead th { background: #f3f4f6; color: #4b5563; text-align: start; font-weight: 700; padding: 9px 10px; border-bottom: 2px solid #e5e7eb; }
  table.items tbody td { padding: 9px 10px; border-bottom: 1px solid #eef0f3; vertical-align: top; }
  table.items tr { page-break-inside: avoid; }
  .c-idx { color: #9ca3af; width: 28px; }
  .c-num { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .c-strong { font-weight: 700; color: #111827; }
  .totals { margin-top: 16px; margin-inline-start: auto; width: 270px; }
  .t-row { display: flex; justify-content: space-between; padding: 5px 0; font-size: 14px; color: #374151; }
  .t-disc { color: #047857; }
  .t-total { border-top: 2px solid #e5e7eb; margin-top: 4px; padding-top: 9px; font-size: 16px; font-weight: 800; color: #111827; }
  .t-total span:last-child { color: ${accent}; }
  .t-note { text-align: end; font-size: 11px; color: #9ca3af; margin-top: 2px; }
  .terms { margin-top: 18px; border-top: 1px solid #eef0f3; padding-top: 10px; font-size: 12px; color: #4b5563; }
  .terms p { margin: 0 0 4px; }
  .sign { display: flex; gap: 40px; margin-top: 34px; }
  .sign-col { flex: 1; }
  .sign-line { height: 34px; border-bottom: 1px solid #9ca3af; }
  .sign-col span { font-size: 12px; color: #6b7280; }
  .footer { margin-top: 26px; border-top: 1px solid #eef0f3; padding-top: 10px; font-size: 11px; color: #9ca3af; text-align: center; }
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
    <div class="head">
      <div>
        ${logoHtml}
        <div class="biz-name">${escapeHtml(provider.value.name || 'שם העסק')}</div>
        ${provider.value.businessId ? `<div class="biz-meta">עוסק / ח.פ ${escapeHtml(provider.value.businessId)}</div>` : ''}
        ${provider.value.address ? `<div class="biz-meta">${escapeHtml(provider.value.address)}</div>` : ''}
        ${providerContact ? `<div class="biz-meta">${providerContact}</div>` : ''}
      </div>
      <div class="meta-box">
        <div class="q-title">${escapeHtml(quoteTitle.value)}</div>
        ${quoteNumber.value ? `<div>מס׳ ${escapeHtml(quoteNumber.value)}</div>` : ''}
        <div>תאריך: ${escapeHtml(formatDateHe(quoteDate.value))}</div>
        ${validityHtml}
      </div>
    </div>
    <div class="rule"></div>
    <div class="party"><strong>לכבוד:</strong> ${escapeHtml(customer.name || 'שם הלקוח')}${customer.company ? ' · ' + escapeHtml(customer.company) : ''}</div>
    ${customerContact ? `<div class="party-meta">${customerContact}</div>` : ''}
    ${subjectHtml}
    <table class="items">
      <thead>
        <tr><th>#</th><th>תיאור</th><th>כמות</th><th>${pricesIncludedVat.value ? 'מחיר ליחידה כולל מע״מ' : 'מחיר ליחידה'}</th><th>סה״כ</th></tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="totals">${totalsHtml}</div>
    ${termsHtml}
    ${signatureHtml}
    <div class="footer">הצעת מחיר זו אינה חשבונית או מסמך חשבונאי · נוצר בחינם ב-Formy</div>
  </div>
</body>
</html>`
}

const printQuote = () => {
  if (!hasItems.value) return
  printError.value = ''
  stopPrint?.()
  stopPrint = printLocalDocument(buildPrintHtml({ autoPrint: false }), {
    onReady: () => emit('result-ready'),
    onRequested: () => emit('print-requested'),
    onError: (reason) => {
      printError.value = 'הדפדפן לא הצליח לפתוח את ההדפסה. הפרטים לא נמחקו. נסו שוב או אפשרו חלונות קופצים באתר.'
      emit('action-failed', reason)
    },
  })
}
</script>
