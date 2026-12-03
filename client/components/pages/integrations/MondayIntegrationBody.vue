<template>
  <article
    dir="rtl"
    class="monday-guide integration-article mt-5 space-y-14 text-base leading-7 text-ink-700"
  >
    <div class="space-y-6">
      <p class="text-pretty text-lg leading-8 text-ink-800">
        כן, אפשר לחבר טופס Formy <span class="monday-keep">ל-monday.com</span>.
        החיבור עובר דרך Make: כל תגובה חדשה נשלחת <span class="monday-keep">מ-Formy</span>
        לתרחיש <span class="monday-keep">ב-Make</span>, והתרחיש יוצר ממנה פריט בלוח
        שבחרתם. אם הטופס מפיק PDF חתום, אפשר להוסיף לפריט גם קישור אליו. לא
        צריך להתקין אפליקציה, ויש כאן תרחיש מוכן שחוסך את רוב ההגדרה.
      </p>

      <ol
        class="monday-route"
        aria-label="הדרך של כל תגובה"
      >
        <li
          v-for="(node, index) in routeNodes"
          :key="node.name"
          class="monday-route-step"
        >
          <UIcon
            v-if="index > 0"
            name="i-heroicons-arrow-left"
            class="monday-route-arrow"
            aria-hidden="true"
          />
          <span class="monday-route-node">
            <span
              dir="ltr"
              class="block text-sm font-semibold leading-6 text-ink-900 sm:text-[0.9375rem]"
            >{{ node.name }}</span>
            <span class="mt-0.5 block text-[0.8125rem] leading-5 text-ink-600">{{ node.note }}</span>
          </span>
        </li>
      </ol>

      <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <a
          :href="MONDAY_BLUEPRINT_PATH"
          :download="MONDAY_BLUEPRINT_FILE_NAME"
          type="application/json"
          class="monday-action monday-action-primary"
        >
          <UIcon
            name="i-heroicons-arrow-down-tray"
            class="h-5 w-5 shrink-0"
            aria-hidden="true"
          />
          <span>הורדת תרחיש מוכן <span class="monday-keep">ל-Make</span></span>
        </a>
        <NuxtLink
          :to="primaryCta.to"
          class="monday-action monday-action-secondary"
        >
          <span>
            <template
              v-for="(piece, index) in splitHebrewPrefixedLatin(primaryCta.label)"
              :key="index"
            >
              <span
                v-if="piece.keep"
                class="monday-keep"
              >{{ piece.text }}</span>
              <template v-else>{{ piece.text }}</template>
            </template>
          </span>
        </NuxtLink>
      </div>
      <p class="text-sm leading-6 text-ink-600">
        התרחיש הוא קובץ JSON שמייבאים <span class="monday-keep">ל-Make.</span> אין <span class="monday-keep">ל-Formy</span> אפליקציה בחנות של
        monday.com או בספריית האפליקציות של Make, ואין בה צורך.
      </p>
    </div>

    <section
      aria-labelledby="monday-preview-heading"
      class="scroll-mt-24 space-y-4"
    >
      <h2
        id="monday-preview-heading"
        class="monday-h2"
      >
        מה נכנס <span class="monday-keep">ל-monday.com</span> מכל תגובה
      </h2>
      <p class="text-pretty">
        כל תגובה הופכת לפריט אחד בלוח. אתם קובעים <span class="monday-keep">ב-Make</span> איזה ערך נכנס לאיזו
        עמודה, כך שהפריט מתאים ללוח שכבר עובד אצלכם.
      </p>

      <figure class="space-y-3">
        <div class="monday-preview">
          <div class="monday-preview-source">
            <div class="monday-sheet">
              <p class="monday-sheet-title">
                תגובה לטופס <span class="monday-keep">ב-Formy</span>
              </p>
              <dl class="monday-pairs">
                <div class="monday-pair">
                  <dt>שם מלא</dt>
                  <dd>נועה לוי</dd>
                </div>
                <div class="monday-pair">
                  <dt>אימייל</dt>
                  <dd><span dir="ltr">noa@example.com</span></dd>
                </div>
                <div class="monday-pair">
                  <dt>טלפון</dt>
                  <dd><span dir="ltr">050-0000000</span></dd>
                </div>
                <div class="monday-pair">
                  <dt>חתימה</dt>
                  <dd class="flex items-center gap-2">
                    <svg
                      class="h-6 w-16 shrink-0 text-ink-700"
                      viewBox="0 0 64 24"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M3 17c5-9 9-12 11-9s-3 9 0 9 6-11 10-10 0 9 3 9 5-6 8-6 2 5 5 5 6-3 9-4"
                        stroke="currentColor"
                        stroke-width="1.6"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                    <span class="monday-badge">
                      <UIcon
                        name="i-heroicons-check-badge"
                        class="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      נחתם
                    </span>
                  </dd>
                </div>
              </dl>
            </div>

            <div
              class="monday-preview-via"
              aria-hidden="true"
            >
              <UIcon
                name="i-heroicons-arrow-down"
                class="h-5 w-5"
              />
              <span dir="ltr">Make</span>
            </div>
          </div>

          <!-- A phone reads the item as label/value pairs. -->
          <div class="monday-sheet monday-sheet-item sm:hidden">
            <p class="monday-sheet-title">
              פריט בלוח monday.com
            </p>
            <dl class="monday-pairs">
              <div
                v-for="cell in itemCells"
                :key="cell.column"
                class="monday-pair"
              >
                <dt>{{ cell.column }}</dt>
                <dd>
                  <MondayItemValue :cell="cell" />
                </dd>
              </div>
            </dl>
          </div>

          <!-- From 640px the item is what a board shows: one row under its
               column names, each column naming the key it was mapped from. -->
          <div class="monday-board hidden sm:block">
            <p class="monday-sheet-title">
              פריט בלוח monday.com
            </p>
            <table class="monday-board-table">
              <thead>
                <tr>
                  <th
                    v-for="cell in itemCells"
                    :key="cell.column"
                    scope="col"
                  >
                    {{ cell.column }}
                    <span
                      :dir="cell.key ? 'ltr' : null"
                      class="monday-board-source"
                      :class="{ 'monday-board-source-key': cell.key }"
                    >{{ cell.source }}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td
                    v-for="cell in itemCells"
                    :key="cell.column"
                  >
                    <MondayItemValue :cell="cell" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <figcaption class="text-sm leading-6 text-ink-600">
          המחשה עם נתונים לדוגמה. בלוח שלכם הפריט יופיע בעיצוב של monday.com,
          עם העמודות שבחרתם.
        </figcaption>
      </figure>
    </section>

    <section
      aria-labelledby="monday-why-heading"
      class="scroll-mt-24 space-y-4"
    >
      <h2
        id="monday-why-heading"
        class="monday-h2"
      >
        מתי כדאי לבחור <span class="monday-keep">ב-Formy</span> בשביל monday.com
      </h2>
      <p class="text-pretty">
        <span class="monday-keep">ל-monday.com</span> יש טפסים משלה, <span dir="ltr">WorkForms</span>. אם צריך רק
        טופס פנייה פשוט, בדקו קודם בחשבון שלכם אם הם מספיקים. Formy מתאימה
        כשהטופס עצמו הוא חלק מהעבודה:
      </p>
      <dl class="monday-rows">
        <div class="monday-row">
          <dt>חתימה בתוך הטופס</dt>
          <dd>שדה חתימה שאפשר לחתום בו מהנייד או מהמחשב, כחלק מהטופס עצמו.</dd>
        </div>
        <div class="monday-row">
          <dt>PDF חתום עם תיעוד</dt>
          <dd>
            לכל תגובה אפשר להפיק PDF, עם תעודת השלמה שמתעדת את תהליך החתימה.
            את הקישור <span class="monday-keep">ל-PDF</span> מעבירים לפריט <span class="monday-keep">ב-monday.com.</span>
          </dd>
        </div>
        <div class="monday-row">
          <dt>סבב חתימות</dt>
          <dd>
            כמה חותמים, בזה אחר זה לפי הסדר שקבעתם, עם מעקב סטטוס לכל נמען ותזכורות
            אוטומטיות באימייל.
          </dd>
        </div>
        <div class="monday-row">
          <dt>תבניות מוכנות בעברית</dt>
          <dd>
            טפסים שאפשר להתחיל מהם ולהתאים לעסק, כולל טפסים ממשלתיים נפוצים כמו
            טופס&nbsp;101.
          </dd>
        </div>
        <div class="monday-row">
          <dt>עברית מקצה לקצה</dt>
          <dd>
            הטופס, עמוד התודה <span class="monday-keep">וה-PDF</span> בנויים מימין לשמאל, וכתובות אימייל ומספרים
            באנגלית נשארים בסדר הנכון.
          </dd>
        </div>
      </dl>
    </section>

    <section
      aria-labelledby="monday-before-heading"
      class="scroll-mt-24 space-y-4"
    >
      <h2
        id="monday-before-heading"
        class="monday-h2"
      >
        מה צריך לפני שמתחילים
      </h2>
      <ul class="space-y-3">
        <li
          v-for="item in prerequisites"
          :key="item"
          class="flex items-start gap-3"
        >
          <UIcon
            name="i-heroicons-check-circle"
            class="mt-1 h-5 w-5 shrink-0 text-brand-600"
            aria-hidden="true"
          />
          <span>
            <template
              v-for="(part, index) in richParts(item)"
              :key="index"
            >
              <span
                v-if="part.code"
                :class="{ 'monday-keep': part.prefix }"
              >{{ part.prefix }}<code
                dir="ltr"
                class="monday-code"
              >{{ part.code }}</code></span>
              <span
                v-else-if="part.ui"
                :class="{ 'monday-keep': part.prefix }"
              >{{ part.prefix }}<span
                dir="ltr"
                class="monday-ui"
              >{{ part.ui }}</span></span>
              <span
                v-else-if="part.keep"
                class="monday-keep"
              >{{ part.text }}</span>
              <template v-else>{{ part.text }}</template>
            </template>
          </span>
        </li>
      </ul>
      <div class="rounded-xl bg-surface-muted p-4 ring-1 ring-inset ring-ink-100 sm:p-5">
        <p class="font-medium text-ink-900">
          אין לכם עדיין חשבון monday.com?
          <a
            :href="MONDAY_REFERRAL_URL"
            :rel="MONDAY_REFERRAL_REL"
            target="_blank"
            class="monday-link inline-flex min-h-11 items-center gap-1 align-middle"
            data-testid="monday-referral-link"
          >
            פתיחת חשבון <span class="monday-keep">ב-monday.com</span>
            <span class="sr-only"> (נפתח בלשונית חדשה)</span>
            <UIcon
              name="i-heroicons-arrow-top-right-on-square"
              class="h-4 w-4 shrink-0"
              aria-hidden="true"
            />
          </a>
        </p>
        <p
          class="text-[0.8125rem] leading-6 text-ink-600"
          data-testid="monday-referral-disclosure"
        >
          {{ MONDAY_REFERRAL_DISCLOSURE }}
        </p>
      </div>
    </section>

    <section
      id="monday-setup"
      aria-labelledby="monday-steps-heading"
      class="scroll-mt-24 space-y-5"
    >
      <h2
        id="monday-steps-heading"
        class="monday-h2"
      >
        איך מחברים טופס <span class="monday-keep">ל-monday.com,</span> שלב אחר שלב
      </h2>

      <ol class="space-y-4">
        <li class="monday-step">
          <span
            class="monday-step-number"
            aria-hidden="true"
          >1</span>
          <div class="monday-step-body">
            <h3 class="monday-h3">
              מורידים את התרחיש ומייבאים אותו <span class="monday-keep">ל-Make</span>
            </h3>
            <a
              :href="MONDAY_BLUEPRINT_PATH"
              :download="MONDAY_BLUEPRINT_FILE_NAME"
              type="application/json"
              class="monday-file"
            >
              <span
                class="monday-file-icon"
                aria-hidden="true"
              >
                <UIcon
                  name="i-heroicons-document-arrow-down"
                  class="h-5 w-5"
                />
              </span>
              <span class="min-w-0 flex-1">
                <span
                  dir="ltr"
                  class="monday-file-name"
                >{{ MONDAY_BLUEPRINT_FILE_NAME }}</span>
                <span
                  dir="ltr"
                  class="monday-file-meta"
                >JSON · {{ MONDAY_BLUEPRINT_SIZE_LABEL }}</span>
                <span
                  dir="ltr"
                  class="monday-file-meta"
                >Custom webhook › Create an Item</span>
              </span>
              <span class="monday-file-cta">הורדה</span>
            </a>
            <p>
              <span class="monday-keep">ב-Make</span> צרו תרחיש חדש, פתחו בעורך התרחיש את תפריט שלוש הנקודות
              ובחרו <span dir="ltr" class="monday-ui">Import blueprint</span>. בחרו את הקובץ <span class="monday-keep">ב-<span dir="ltr" class="monday-ui">Choose File</span></span> ולחצו <span dir="ltr" class="monday-ui">Save</span>.
            </p>
            <p class="text-sm leading-6 text-ink-600">
              בתרחיש יש שני מודולים: <span dir="ltr" class="monday-ui">Webhooks › Custom webhook</span>, שמקבל את התגובות <span class="monday-keep">מ-Formy,</span> <span class="monday-keep">ו-<span dir="ltr" class="monday-ui">monday.com › Create an Item</span>,</span> שיוצר את הפריט.
            </p>
          </div>
        </li>

        <li class="monday-step">
          <span
            class="monday-step-number"
            aria-hidden="true"
          >2</span>
          <div class="monday-step-body">
            <h3 class="monday-h3">
              יוצרים כתובת Webhook <span class="monday-keep">ב-Make</span>
            </h3>
            <p>
              לחצו על המודול הראשון, <span dir="ltr" class="monday-ui">Custom webhook</span>, ואז על <span dir="ltr" class="monday-ui">Add</span>. תנו <span class="monday-keep">ל-Webhook</span> שם, למשל Formy, ולחצו <span dir="ltr" class="monday-ui">Save</span>. העתיקו את הכתובת שמוצגת.
            </p>
          </div>
        </li>

        <li class="monday-step">
          <span
            class="monday-step-number"
            aria-hidden="true"
          >3</span>
          <div class="monday-step-body">
            <h3 class="monday-h3">
              מדביקים את הכתובת <span class="monday-keep">ב-Formy</span>
            </h3>
            <p>
              <span class="monday-keep">ב-Formy</span> פתחו את הטופס, עברו ללשונית <span class="monday-ui">אינטגרציות</span>
              ולחצו <span class="monday-ui">הוספת אינטגרציה</span>. באזור
              <span class="monday-ui">אוטומציה</span> בחרו <span class="monday-ui">Make</span>,
              הדביקו את הכתובת בשדה <span class="monday-ui">כתובת ה-Webhook מ-Make</span>
              ולחצו <span class="monday-ui">שמירה</span>.
            </p>
          </div>
        </li>

        <li class="monday-step">
          <span
            class="monday-step-number"
            aria-hidden="true"
          >4</span>
          <div class="monday-step-body">
            <h3 class="monday-h3">
              רוצים קישור <span class="monday-keep">ל-PDF?</span> מפעילים אותו בטופס
            </h3>
            <p>
              בעורך הטופס לחצו <span class="monday-ui">הגדרות</span> ועברו
              ללשונית <span class="monday-ui">שליחה ותגובות</span>. באזור
              <span class="monday-ui">קובץ PDF של תגובות</span> הפעילו את
              <span class="monday-ui">יצירת PDF לכל תגובה</span>, ובשדה
              <span class="monday-ui">צירוף לאוטומציות</span> בחרו
              <span class="monday-ui">להוסיף קישור הורדה בלבד</span>.
            </p>
            <p class="text-sm leading-6 text-ink-600">
              עשו את זה לפני תגובת הבדיקה, כדי <span class="monday-keep">ש-<code dir="ltr" class="monday-code">pdf_url</code></span> יופיע ברשימת השדות למיפוי. בלי ההגדרה הזו Formy לא
              שולחת קישור <span class="monday-keep">ל-PDF.</span>
            </p>
          </div>
        </li>

        <li class="monday-step">
          <span
            class="monday-step-number"
            aria-hidden="true"
          >5</span>
          <div class="monday-step-body">
            <h3 class="monday-h3">
              שולחים תגובת בדיקה
            </h3>
            <p>
              מלאו את הטופס ושלחו אותו פעם אחת עם נתונים לדוגמה, וחתמו אם יש בו
              חתימה, כדי שתהיה בתרחיש תגובה שאפשר למפות ממנה. אם אין שדות לבחירה
              במיפוי, פתחו את מודול <span class="monday-keep">ה-Webhook,</span> לחצו
              <span dir="ltr" class="monday-ui">Detect new values</span> ושלחו תגובה נוספת.
            </p>
          </div>
        </li>

        <li class="monday-step">
          <span
            class="monday-step-number"
            aria-hidden="true"
          >6</span>
          <div class="monday-step-body">
            <h3 class="monday-h3">
              מחברים את monday.com ובוחרים לוח
            </h3>
            <p>
              פתחו את המודול <span dir="ltr" class="monday-ui">Create an Item</span> ולחצו <span dir="ltr" class="monday-ui">Create a connection</span>. בשדה <span dir="ltr" class="monday-ui">Connection type</span> בחרו monday.com, ובשדה <span dir="ltr" class="monday-ui">API key</span> הדביקו את הטוקן האישי שלכם. אחר כך בחרו את הלוח בשדה
              <span dir="ltr" class="monday-ui">Board</span> ואת הקבוצה בשדה <span dir="ltr" class="monday-ui">Group</span>.
            </p>
            <p class="text-sm leading-6 text-ink-600">
              את הטוקן מוצאים <span class="monday-keep">ב-monday.com:</span> תמונת הפרופיל ›
              <span dir="ltr" class="monday-ui">Developers</span> › <span dir="ltr" class="monday-ui">API token</span> › <span dir="ltr" class="monday-ui">Show</span>. לפני שמשתמשים בו, בדקו למה הוא נותן גישה,
              והדביקו אותו רק <span class="monday-keep">ב-Make.</span>
            </p>
          </div>
        </li>

        <li class="monday-step">
          <span
            class="monday-step-number"
            aria-hidden="true"
          >7</span>
          <div class="monday-step-body">
            <h3 class="monday-h3">
              בוחרים שם לפריט וממפים עמודות
            </h3>
            <p>
              בשדה <span dir="ltr" class="monday-ui">Item Name</span> התרחיש כבר ממלא את שם הטופס ומספר התגובה. כדי
              שהפריט ייקרא בשם הפונה, החליפו את הערך בשדה השם מתוך
              <code dir="ltr" class="monday-code">data</code>. לכל עמודה שתרצו למלא בחרו ערך מתוך
              <code dir="ltr" class="monday-code">data</code>, ותמיד את <span class="monday-keep">ה-<code dir="ltr" class="monday-code">value</code></span> שלו. לעמודת קישור בחרו
              <code dir="ltr" class="monday-code">pdf_url</code>.
            </p>
          </div>
        </li>

        <li class="monday-step">
          <span
            class="monday-step-number"
            aria-hidden="true"
          >8</span>
          <div class="monday-step-body">
            <h3 class="monday-h3">
              בודקים ומפעילים
            </h3>
            <p>
              לחצו <span dir="ltr" class="monday-ui">Run once</span> ושלחו תגובה נוספת. בדקו בלוח שנוצר פריט עם השם
              והעמודות הנכונים, ושהקישור <span class="monday-keep">ל-PDF</span> נפתח. אם הכול תקין, שמרו את
              התרחיש והפעילו אותו, ובהגדרות התזמון שלו ודאו שמסומן
              <span dir="ltr" class="monday-ui">Immediately as data arrives</span>.
            </p>
          </div>
        </li>
      </ol>

      <p class="rounded-xl bg-brand-50/70 p-4 text-sm leading-6 text-ink-700 ring-1 ring-inset ring-brand-100">
        אפשר להדביק את אותה כתובת בכמה טפסים, אבל המיפוי נעשה לפי מזהי השדות של
        כל טופס. לכן הכי פשוט להקים תרחיש נפרד לכל טופס.
      </p>
    </section>

    <section
      id="monday-pdf"
      aria-labelledby="monday-pdf-heading"
      class="scroll-mt-24 space-y-4"
    >
      <h2
        id="monday-pdf-heading"
        class="monday-h2"
      >
        איך שומרים את <span class="monday-keep">ה-PDF</span> החתום <span class="monday-keep">ב-monday.com</span>
      </h2>
      <p class="text-pretty">
        כשקישור <span class="monday-keep">ה-PDF</span> מופעל בטופס, Formy שולחת בכל תגובה את
        <code dir="ltr" class="monday-code">pdf_url</code>: קישור להורדת <span class="monday-keep">ה-PDF</span> של התגובה, עם החתימות שנאספו. יש
        שתי דרכים להכניס אותו <span class="monday-keep">ל-monday.com:</span>
      </p>

      <div class="grid gap-3 sm:grid-cols-2">
        <div class="monday-option">
          <h3 class="monday-h3">
            קישור בעמודת קישור
          </h3>
          <p>
            ממפים את <code dir="ltr" class="monday-code">pdf_url</code> לעמודה מסוג <span dir="ltr" class="monday-ui">Link</span>. זו הדרך המהירה, אבל הקישור תקף {{ PDF_LINK_LIFETIME_DAYS }}
            ימים מרגע השליחה, ואחר כך כבר לא נפתח.
          </p>
        </div>
        <div class="monday-option">
          <h3 class="monday-h3">
            קובץ בעמודת קבצים
          </h3>
          <p>
            מוסיפים אחרי <span dir="ltr" class="monday-ui">Create an Item</span> שני מודולים: <span dir="ltr" class="monday-ui">HTTP › Download a file</span> עם
            <code dir="ltr" class="monday-code">pdf_url</code> בכתובת, ואז מודול monday.com בשם <span dir="ltr" class="monday-ui">Add a File to a File Column Value</span>,
            עם הפריט שנוצר ועמודה מסוג <span dir="ltr" class="monday-ui">Files</span>. כמה זמן הקובץ נשמר בעמודת Files, בודקים <span class="monday-keep">ב-monday.com.</span>
          </p>
        </div>
      </div>

      <ul class="space-y-2 text-sm leading-6 text-ink-600">
        <li class="flex items-start gap-2">
          <UIcon
            name="i-heroicons-information-circle"
            class="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
            aria-hidden="true"
          />
          <span>
            לפני שני המודולים של הקובץ הוסיפו מסנן שממשיך רק כשיש <code dir="ltr" class="monday-code">pdf_url</code>, כדי שתגובה בלי PDF לא תיכשל.
          </span>
        </li>
        <li class="flex items-start gap-2">
          <UIcon
            name="i-heroicons-information-circle"
            class="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
            aria-hidden="true"
          />
          <span>
            בסבב חתימות עם כמה חותמים, Formy שולחת את התגובה כשהיא נשלחת. כל עוד
            הקישור תקף הוא מציג את הגרסה העדכנית של המסמך, אבל קובץ שהועתק
            <span class="monday-keep">ל-monday.com</span> הוא הגרסה מרגע השליחה.
          </span>
        </li>
        <li class="flex items-start gap-2">
          <UIcon
            name="i-heroicons-information-circle"
            class="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
            aria-hidden="true"
          />
          <span>
            כל מי שיש לו את הקישור יכול לפתוח את המסמך עד שהוא פג, ולכן כדאי
            לשמור את הלוח פרטי.
          </span>
        </li>
        <li class="flex items-start gap-2">
          <UIcon
            name="i-heroicons-information-circle"
            class="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
            aria-hidden="true"
          />
          <span>
            לא כדאי לבחור באפשרות שמצרפת גם את הקובץ עצמו בקידוד Base64:
            כשהקובץ המקודד גדול <span class="monday-keep">מ-4MB,</span> הוא לא
            מצורף לשליחה של Formy <span class="monday-keep">ל-Make,</span> ומגיע רק
            הקישור.
          </span>
        </li>
      </ul>
    </section>

    <section
      aria-labelledby="monday-payload-heading"
      class="scroll-mt-24 space-y-4"
    >
      <h2
        id="monday-payload-heading"
        class="monday-h2"
      >
        מה Formy שולחת <span class="monday-keep">ל-Make</span> בכל תגובה
      </h2>
      <dl class="monday-rows">
        <div
          v-for="field in payloadFields"
          :key="field.keys.join()"
          class="monday-row"
        >
          <dt class="flex flex-wrap gap-1.5">
            <code
              v-for="key in field.keys"
              :key="key"
              dir="ltr"
              class="monday-code"
            >{{ key }}</code>
          </dt>
          <dd>
            <template
              v-for="(part, index) in richParts(field.meaning)"
              :key="index"
            >
              <span
                v-if="part.code"
                :class="{ 'monday-keep': part.prefix }"
              >{{ part.prefix }}<code
                dir="ltr"
                class="monday-code"
              >{{ part.code }}</code></span>
              <span
                v-else-if="part.ui"
                :class="{ 'monday-keep': part.prefix }"
              >{{ part.prefix }}<span
                dir="ltr"
                class="monday-ui"
              >{{ part.ui }}</span></span>
              <span
                v-else-if="part.keep"
                class="monday-keep"
              >{{ part.text }}</span>
              <template v-else>{{ part.text }}</template>
            </template>
          </dd>
        </div>
      </dl>
      <p class="text-sm leading-6 text-ink-600">
        שדות מוסתרים בטופס נשלחים גם הם, אז אל תשמרו בהם מידע שלא צריך להגיע
        <span class="monday-keep">ל-monday.com.</span>
      </p>
    </section>

    <section
      aria-labelledby="monday-mapping-heading"
      class="scroll-mt-24 space-y-4"
    >
      <h2
        id="monday-mapping-heading"
        class="monday-h2"
      >
        לאיזו עמודה למפות כל שדה
      </h2>
      <p>
        ממפים לפי סוג העמודה בלוח, לא רק לפי השם שלה. ערך של שדה מגיע
        <span class="monday-keep">ב-<code
          dir="ltr"
          class="monday-code"
        >data[field-id].value</code>,</span> ואת מה שכל סוג עמודה מקבל בודקים
        בהגדרות הלוח.
      </p>
      <div
        class="overflow-x-auto rounded-lg border border-ink-100 bg-white"
        tabindex="0"
      >
        <table class="min-w-full divide-y divide-ink-100 text-start text-sm [&_th]:text-start">
          <thead class="bg-ink-50/70">
            <tr>
              <th
                scope="col"
                class="px-4 py-3 font-bold text-ink-950"
              >
                שדה בטופס
              </th>
              <th
                scope="col"
                class="px-4 py-3 font-bold text-ink-950"
              >
                עמודה <span class="monday-keep">ב-monday.com</span>
              </th>
              <th
                scope="col"
                class="px-4 py-3 font-bold text-ink-700"
              >
                מה לבדוק
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-ink-100">
            <tr
              v-for="row in columnMapping"
              :key="row.field"
            >
              <th
                scope="row"
                class="px-4 py-3 font-semibold text-ink-950"
              >
                {{ row.field }}
              </th>
              <td
                class="px-4 py-3 text-ink-700"
                dir="ltr"
              >
                {{ row.column }}
              </td>
              <td class="px-4 py-3 text-ink-600">
                <template
                  v-for="(part, index) in keepPrefixedWords(row.check)"
                  :key="index"
                >
                  <span
                    v-if="part.keep"
                    class="monday-keep"
                  >{{ part.text }}</span>
                  <template v-else>
                    {{ part.text }}
                  </template>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section
      aria-labelledby="monday-troubleshooting-heading"
      class="scroll-mt-24 space-y-4"
    >
      <h2
        id="monday-troubleshooting-heading"
        class="monday-h2"
      >
        תקלות נפוצות ומה עושים
      </h2>
      <dl class="monday-rows">
        <div
          v-for="issue in troubleshooting"
          :key="issue.problem"
          class="monday-row"
        >
          <dt>
            <template
              v-for="(piece, index) in splitHebrewPrefixedLatin(issue.problem)"
              :key="index"
            >
              <span
                v-if="piece.keep"
                class="monday-keep"
              >{{ piece.text }}</span>
              <template v-else>{{ piece.text }}</template>
            </template>
          </dt>
          <dd>
            <template
              v-for="(part, index) in richParts(issue.fix)"
              :key="index"
            >
              <span
                v-if="part.code"
                :class="{ 'monday-keep': part.prefix }"
              >{{ part.prefix }}<code
                dir="ltr"
                class="monday-code"
              >{{ part.code }}</code></span>
              <span
                v-else-if="part.ui"
                :class="{ 'monday-keep': part.prefix }"
              >{{ part.prefix }}<span
                dir="ltr"
                class="monday-ui"
              >{{ part.ui }}</span></span>
              <span
                v-else-if="part.keep"
                class="monday-keep"
              >{{ part.text }}</span>
              <template v-else>{{ part.text }}</template>
            </template>
          </dd>
        </div>
      </dl>
    </section>

    <section
      aria-labelledby="monday-cta-heading"
      class="bg-brand-gradient-strong relative overflow-hidden rounded-2xl px-6 py-8 text-center sm:px-10"
    >
      <h2
        id="monday-cta-heading"
        class="text-balance text-xl font-semibold leading-8 text-white sm:text-2xl"
      >
        טופס חתום אחד, <span class="monday-keep">פריט אחד ב-monday.com</span>
      </h2>
      <p class="mx-auto mt-2 max-w-md text-pretty text-[0.9375rem] leading-7 text-white">
        מתחילים מטופס <span class="monday-keep">ב-Formy,</span> ומחברים אותו ללוח עם התרחיש המוכן.
      </p>
      <div class="mt-5 flex flex-col items-center justify-center gap-3 sm:flex-row">
        <NuxtLink
          :to="primaryCtaFinal.to"
          class="monday-action monday-action-inverse"
        >
          <span>
            <template
              v-for="(piece, index) in splitHebrewPrefixedLatin(primaryCtaFinal.label)"
              :key="index"
            >
              <span
                v-if="piece.keep"
                class="monday-keep"
              >{{ piece.text }}</span>
              <template v-else>{{ piece.text }}</template>
            </template>
          </span>
        </NuxtLink>
        <a
          :href="MONDAY_BLUEPRINT_PATH"
          :download="MONDAY_BLUEPRINT_FILE_NAME"
          type="application/json"
          class="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 font-semibold text-white underline decoration-white/60 underline-offset-4 hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <UIcon
            name="i-heroicons-arrow-down-tray"
            class="h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          הורדת התרחיש
        </a>
      </div>
    </section>

    <section
      aria-labelledby="monday-related-heading"
      class="space-y-4"
    >
      <h2
        id="monday-related-heading"
        class="monday-h2"
      >
        עוד מדריכים שכדאי להכיר
      </h2>
      <ul class="divide-y divide-ink-100 border-y border-ink-100">
        <li
          v-for="link in relatedLinks"
          :key="link.to"
        >
          <NuxtLink
            :to="link.to"
            class="group flex min-h-11 items-start gap-3 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            <span class="min-w-0 flex-1">
              <span class="block font-semibold text-ink-900 group-hover:text-brand-700">
                <template
                  v-for="(piece, index) in splitHebrewPrefixedLatin(link.title)"
                  :key="index"
                >
                  <span
                    v-if="piece.keep"
                    class="monday-keep"
                  >{{ piece.text }}</span>
                  <template v-else>{{ piece.text }}</template>
                </template>
              </span>
              <span class="mt-0.5 block text-sm leading-6 text-ink-600">
                <template
                  v-for="(piece, index) in splitHebrewPrefixedLatin(link.description)"
                  :key="index"
                >
                  <span
                    v-if="piece.keep"
                    class="monday-keep"
                  >{{ piece.text }}</span>
                  <template v-else>{{ piece.text }}</template>
                </template>
              </span>
            </span>
            <UIcon
              name="i-heroicons-arrow-left"
              class="mt-1 h-4 w-4 shrink-0 text-ink-500 transition-transform group-hover:-translate-x-0.5 group-hover:text-brand-600 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </NuxtLink>
        </li>
      </ul>
    </section>

    <section
      aria-labelledby="monday-faq-heading"
      class="space-y-4"
    >
      <h2
        id="monday-faq-heading"
        class="monday-h2"
      >
        שאלות נפוצות
      </h2>
      <dl class="space-y-6">
        <div class="space-y-2">
          <dt class="font-semibold text-ink-900">
            האם <span class="monday-keep">ל-Formy</span> יש אינטגרציה עם monday.com?
          </dt>
          <dd class="leading-7 text-ink-600">
            כן, דרך Make. כל תגובה לטופס <span class="monday-keep">ב-Formy</span> יוצרת פריט בלוח monday.com שבחרתם, ואפשר להוסיף לפריט קישור <span class="monday-keep">ל-PDF</span> החתום. אין <span class="monday-keep">ל-Formy</span> אפליקציה בחנות האפליקציות של monday.com, והחיבור לא דורש להתקין דבר.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-ink-900">
            איך מעבירים טפסים <span class="monday-keep">ל-monday.com</span> (מאנדיי) בלי להעתיק ידנית?
          </dt>
          <dd class="leading-7 text-ink-600">
            מחברים את הטופס <span class="monday-keep">ב-Formy</span> לתרחיש <span class="monday-keep">ב-Make</span> שיוצר פריט <span class="monday-keep">ב-monday.com</span> בכל תגובה. בעמוד הזה יש קובץ תרחיש מוכן לייבוא, כך שנשאר להדביק כתובת אחת <span class="monday-keep">ב-Formy,</span> לחבר את monday.com ולבחור אילו עמודות למלא.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-ink-900">
            אפשר לקבל <span class="monday-keep">ב-monday.com</span> את הטופס החתום?
          </dt>
          <dd class="leading-7 text-ink-600">
            כן. כשמפעילים בטופס את צירוף <span class="monday-keep">ה-PDF</span> לאוטומציות, כל תגובה מגיעה עם קישור <span class="monday-keep">ל-PDF,</span> ואפשר לשים אותו בעמודת קישור. הקישור תקף 7 ימים, ולכן מי שרוצה את המסמך עצמו בפריט מעתיק אותו לעמודת Files.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-ink-900">
            צריך להתקין אפליקציה <span class="monday-keep">ב-monday.com</span> או <span class="monday-keep">ב-Make?</span>
          </dt>
          <dd class="leading-7 text-ink-600">
            לא. התרחיש המוכן בנוי מהמודולים Custom webhook <span class="monday-keep">ו-monday.com,</span> ובצד של Formy משתמשים בכרטיס Make שבלשונית האינטגרציות. <span class="monday-keep">ל-monday.com</span> מתחברים מתוך Make עם טוקן API אישי.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-ink-900">
            כמה עולה החיבור?
          </dt>
          <dd class="leading-7 text-ink-600">
            כרטיס Make זמין גם במסלול Free של Formy, ותגובות רגילות לטופס אינן מוגבלות בכל המסלולים. את העלות בצד של Make ושל monday.com בודקים במסלול שלכם בכל אחת מהן. מסמכים שנשלחים לחתימה נספרים לפי המסלול שלכם <span class="monday-keep">ב-Formy.</span>
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-ink-900">
            WorkForms של monday.com או Formy: מה מתאים לי?
          </dt>
          <dd class="leading-7 text-ink-600">
            אם מספיק לכם טופס פנייה פשוט, בדקו בחשבון monday.com שלכם מה WorkForms מציע, לפני שמוסיפים כלי נוסף. Formy מתאימה כשצריך חתימה בתוך הטופס, PDF חתום עם תיעוד, סבב חתימות של כמה אנשים או תבניות מוכנות בעברית, והיא מעבירה את התוצאה <span class="monday-keep">ל-monday.com</span> דרך Make.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-ink-900">
            מה קורה אם Make או monday.com לא זמינים?
          </dt>
          <dd class="leading-7 text-ink-600">
            התגובה נשמרת <span class="monday-keep">ב-Formy</span> בכל מקרה. אם השליחה <span class="monday-keep">ל-Make</span> נכשלת, Formy מסמנת שגיאה בהיסטוריית החיבור ושולחת אימייל לבעלי הטופס, אבל לא שולחת שוב לבד. אם Make קיבלה את התגובה אבל פריט לא נוצר, בדקו בהיסטוריית ההרצות <span class="monday-keep">ב-Make</span> אם המודול של monday.com נכשל.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-ink-900">
            האם החתימה <span class="monday-keep">ב-Formy</span> היא חתימה אלקטרונית מאושרת?
          </dt>
          <dd class="leading-7 text-ink-600">
            לא. Formy מספקת חתימה אלקטרונית עם תיעוד של תהליך החתימה, ואינה גורם מאשר. מסמך שמחייב חתימה אלקטרונית מאושרת צריך גורם מאשר רשום.
          </dd>
        </div>
      </dl>
    </section>
  </article>
</template>

<script setup>
import MondayItemValue from '~/components/pages/integrations/MondayItemValue.vue'
import { splitHebrewPrefixedLatin } from '~/lib/bidi.js'
import {
  MONDAY_BLUEPRINT_FILE_NAME,
  MONDAY_BLUEPRINT_PATH,
  MONDAY_BLUEPRINT_SIZE_LABEL,
  MONDAY_REFERRAL_DISCLOSURE,
  MONDAY_REFERRAL_REL,
  MONDAY_REFERRAL_URL,
  PDF_LINK_LIFETIME_DAYS,
} from '~/lib/integrations/monday.js'

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false),
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const ctaFor = (ref) => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref } }, label: 'יצירת טופס ב-Formy' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref } }, label: 'יצירת טופס ב-Formy' }
}
const primaryCta = computed(() => ctaFor('guide_monday_integration'))
const primaryCtaFinal = computed(() => ctaFor('guide_monday_integration_final'))

const richParts = (parts) => (Array.isArray(parts) ? parts : [parts])
  .flatMap((part) => (typeof part === 'string' ? splitHebrewPrefixedLatin(part) : [part]))

const routeNodes = [
  { name: 'Formy', note: 'הטופס נשלח' },
  { name: 'Make', note: 'התרחיש מקבל אותו' },
  { name: 'monday.com', note: 'נוצר פריט בלוח' },
]

// The sample item: each column, the payload key it was mapped from, and its
// value. Synthetic, and labelled as an illustration under the figure.
const itemCells = [
  { column: 'שם הפריט', source: 'value', key: true, kind: 'name', value: 'נועה לוי' },
  { column: 'סטטוס', source: 'ערך קבוע', key: false, kind: 'status', value: 'חדש' },
  { column: 'אימייל', source: 'value', key: true, kind: 'ltr', value: 'noa@example.com' },
  { column: 'טלפון', source: 'value', key: true, kind: 'ltr', value: '050-0000000' },
  { column: 'PDF', source: 'pdf_url', key: true, kind: 'pdf', value: 'מסמך חתום' },
]

const prerequisites = [
  'חשבון Formy. כרטיס Make זמין גם במסלול Free.',
  'חשבון Make. את העלות בודקים במסלול שלכם שם.',
  'חשבון monday.com ולוח עם העמודות שתרצו למלא, למשל טקסט, אימייל, טלפון וקישור ל-PDF.',
]

// Text parts: plain strings, `{ code }` for payload keys, `{ ui }` for a
// label the reader will see in Make or monday.com. A `prefix` ("ו-") is kept on
// the line of the key or label it belongs to, and so is a Hebrew prefix inside
// a string ("ב-Make").
const payloadFields = [
  {
    keys: ['form_title', 'form_id', 'form_slug'],
    meaning: ['איזה טופס שלח. שימושי כשכמה טפסים שולחים לאותו תרחיש.'],
  },
  {
    keys: ['submission_id'],
    meaning: ['מספר התגובה ב-Formy. נשלח בכל תגובה, וטוב לשמור אותו בעמודה כדי לזהות את התגובה אחר כך.'],
  },
  {
    keys: ['data'],
    meaning: [
      'התשובות, לפי מזהה השדה. לכל שדה יש ', { code: 'value' }, ' (הערך), ', { code: 'name' },
      ' (כותרת השדה) ', { prefix: 'ו-', code: 'type' }, ' (סוג השדה). ממפים תמיד את ', { code: 'value' },
      ', כי כותרת יכולה להשתנות.',
    ],
  },
  {
    keys: ['pdf_url'],
    meaning: [`קישור ל-PDF של התגובה, רק כשהפעלתם בטופס צירוף לאוטומציות. תקף ${PDF_LINK_LIFETIME_DAYS} ימים.`],
  },
  {
    keys: ['edit_link'],
    meaning: ['קישור לעריכת התגובה, רק כשעריכת תגובות מופעלת בטופס.'],
  },
  {
    keys: ['attribution'],
    meaning: ['מאיפה הגיע הממלא, למשל קמפיין, רק כשיש מידע כזה.'],
  },
]

const troubleshooting = [
  {
    problem: 'אין שדות לבחירה במיפוי',
    fix: [
      'Make עוד לא קיבלה תגובה מהטופס. פתחו את מודול ה-Webhook, לחצו ',
      { ui: 'Detect new values' }, ' ושלחו תגובה נוספת.',
    ],
  },
  {
    problem: 'התגובה נשלחה, אבל לא נוצר פריט',
    fix: ['בדקו ב-Make שהתרחיש פעיל, ובהיסטוריית ההרצות אם המודול של monday.com החזיר שגיאה. ב-Formy, בהיסטוריה של חיבור Make, רואים אם השליחה הצליחה. אם היא נכשלה, Formy שולחת אימייל לבעלי הטופס, אבל לא שולחת שוב לבד.'],
  },
  {
    problem: 'שגיאת הרשאה או עמודה חסרה ב-monday.com',
    fix: ['בדקו שלמשתמש שהטוקן שלו מחובר ב-Make יש גישה ללוח, ושהעמודות שבמיפוי לא נמחקו או שונו. עדכנו את החיבור או את המיפוי בהתאם.'],
  },
  {
    problem: 'אין pdf_url בתגובה',
    fix: ['בדקו שבטופס מופעלים יצירת PDF לכל תגובה וצירוף לאוטומציות. אם ה-PDF עוד לא היה מוכן בזמן השליחה, התגובה נשלחת בלעדיו.'],
  },
  {
    problem: 'הקישור ל-PDF לא נפתח',
    fix: [`עברו יותר מ-${PDF_LINK_LIFETIME_DAYS} ימים מהשליחה. כדי שהמסמך עצמו יהיה בפריט, העתיקו אותו לעמודת קבצים כמו שמוסבר למעלה.`],
  },
  {
    problem: 'נוצר פריט כפול',
    fix: [
      'כשעריכת תגובות מופעלת, תגובה שנערכה נשלחת שוב ויוצרת פריט נוסף. כדי לעדכן במקום ליצור, שמרו את ',
      { code: 'submission_id' }, ' בעמודה, וחפשו אותו לפני יצירת פריט עם המודול ',
      { ui: 'Search Items in the Board by Column Values' }, '.',
    ],
  },
  {
    problem: 'אחרי timeout לא ברור אם הפריט נוצר',
    fix: [
      'ייתכן שהפריט כבר נוצר. לפני שמריצים שוב, חפשו בלוח את ',
      { code: 'submission_id' }, ' של התגובה. תשובה שנכשלה לא אומרת שלא נכתב כלום.',
    ],
  },
  {
    problem: 'monday.com דוחה בקשות בגלל מגבלת קצב',
    fix: ['את המגבלות בודקים בתיעוד של monday.com, ואת הניסיונות החוזרים מגדירים בתרחיש ב-Make. קבעו גבול למספר הניסיונות, כדי שתגובות לא יצטברו בלי סוף.'],
  },
  {
    problem: 'Make הפסיקה לקבל תגובות',
    fix: ['בדקו ב-Make שה-Webhook עדיין קיים ומחובר לתרחיש פעיל. אם לא, צרו כתובת חדשה והדביקו אותה ב-Formy.'],
  },
]

// Moved from the former monday-integration feature page when it merged here (the 4 Nov 2026
// verdict, executed 26 Nov 2026).
const columnMapping = [
  { field: 'שם ונושא הפנייה', column: 'Item name / Text / Long text', check: 'מגדירים את המיפוי בעצמכם. אף שדה לא מומר לבד.' },
  { field: 'אימייל', column: 'Email', check: 'אותה כתובת יכולה לשלוח שתי פניות שונות, ולכן היא לא מזהה של פנייה.' },
  { field: 'טלפון', column: 'Phone', check: 'בודקים בפריט שהמספר נשמר כמו שהוקלד.' },
  { field: 'סוג פנייה או סטטוס התחלתי', column: 'Status', check: 'הערך צריך להתאים לאחת התוויות שהוגדרו בעמודה.' },
  { field: 'אחראי בצוות', column: 'People', check: 'את מה שעמודת People מקבלת בודקים בתיעוד של monday.com.' },
  { field: 'קובץ מצורף', column: 'Files', check: 'העלאת קבצים זמינה מ-Lite. נשלח קישור זמני לקובץ, לא הקובץ עצמו.' },
  { field: 'מקור הפנייה (UTM)', column: 'Text', check: 'ממפים רק ערך שקיים בתגובה. שדה ריק לא אומר שהמקור ידוע.' },
  { field: 'מזהה התגובה', column: 'Text', check: 'שומרים את submission_id כדי לזהות שליחה חוזרת ולחפש לפניה.' },
]

// A Hebrew prefix stays on the line of the Latin word it belongs to ("מ-Lite"), as everywhere on the page.
const keepPrefixedWords = text => text
  .split(/((?<![\u05D0-\u05EA])[\u05D0-\u05EA]{1,3}-[A-Za-z0-9][^\s.,;:]*)/)
  .filter(Boolean)
  .map(part => ({ text: part, keep: /^[\u05D0-\u05EA]{1,3}-[A-Za-z0-9]/.test(part) }))

const relatedLinks = [
  {
    to: '/integrations/how-to-connect-your-form-with-make',
    title: 'מדריך Make לטפסי Formy',
    description: 'כל מה שכדאי לדעת על כרטיס Make, המטען שנשלח ושליטה מלאה מתוך Make.',
  },
  {
    to: '/features/webhooks',
    title: 'Webhook ישיר למערכת שלכם',
    description: 'אותו מטען, נשלח ישירות לכתובת שתבחרו, עם ניסיונות חוזרים במשך יום.',
  },
  {
    to: '/features/send-for-signature',
    title: 'שליחת מסמך לחתימה',
    description: 'איך שולחים טופס לחתימה מרחוק ומקבלים PDF חתום.',
  },
]
</script>

<style scoped>
.monday-h2 {
  font-size: 1.5rem;
  line-height: 2rem;
  font-weight: 600;
  color: var(--color-ink-900);
  text-wrap: balance;
}

.monday-h3 {
  font-size: var(--text-lg);
  line-height: 1.75rem;
  font-weight: 600;
  color: var(--color-ink-900);
  text-wrap: balance;
}

/* Formy → Make → monday.com: one row on every width, so the route reads as a
 * sentence rather than a diagram to scroll past. */
.monday-route {
  display: flex;
  align-items: stretch;
  gap: 0.25rem;
}

.monday-route-step {
  display: flex;
  flex: 1 1 0;
  align-items: stretch;
  gap: 0.25rem;
  min-width: 0;
}

.monday-route-node {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
  padding: 0.625rem 0.375rem;
  border-radius: 0.875rem;
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
  text-align: center;
}

.monday-route-arrow {
  flex: none;
  align-self: center;
  width: 1rem;
  height: 1rem;
  color: var(--color-ink-500);
}

@media (min-width: 640px) {
  .monday-route,
  .monday-route-step {
    gap: 0.5rem;
  }

  .monday-route-node {
    padding-inline: 0.75rem;
  }
}

.monday-action {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.625rem 1.25rem;
  border-radius: 0.75rem;
  font-size: 0.9375rem;
  font-weight: 600;
  line-height: 1.5rem;
  text-decoration: none;
  transition:
    background-color var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.monday-action:focus-visible {
  outline: 2px solid var(--color-brand-600);
  outline-offset: 2px;
}

.monday-action-primary {
  background: var(--color-brand-500);
  color: white;
  box-shadow: 0 6px 16px -10px rgb(30 79 208 / 0.6);
}

.monday-action-primary:hover {
  background: var(--color-brand-600);
}

.monday-action-secondary {
  border: 1px solid var(--color-ink-200);
  background: white;
  color: var(--color-ink-900);
}

.monday-action-secondary:hover {
  border-color: var(--color-brand-200);
  background: var(--color-brand-50);
}

/* On the closing band: white face, and a white focus ring the gradient
 * cannot swallow. */
.monday-action-inverse {
  background: white;
  color: var(--color-brand-700);
  box-shadow: var(--shadow-sm);
}

.monday-action-inverse:hover {
  background: var(--color-brand-50);
}

.monday-action-inverse:focus-visible {
  outline-color: white;
}

/* A response sheet and the item it becomes: the 14px paper tile with a top
 * rule, the item's rule in brand blue. Stacked at every width, so from 640px
 * the item can span the column as a board row. */
.monday-preview {
  display: grid;
  gap: 0.75rem;
}

.monday-preview-source {
  display: grid;
  gap: 0.75rem;
}

@media (min-width: 640px) {
  .monday-preview-source {
    max-width: 22rem;
  }
}

.monday-sheet {
  position: relative;
  overflow: hidden;
  padding: 1rem 1rem 0.75rem;
  border-radius: 0.875rem;
  border: 1px solid var(--color-ink-100);
  background: white;
  box-shadow: var(--shadow-sm);
}

.monday-sheet::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 3px;
  background: var(--color-ink-200);
}

.monday-sheet-item::before {
  background: var(--color-brand-500);
}

.monday-sheet-title {
  font-size: 0.8125rem;
  line-height: 1.25rem;
  font-weight: 600;
  color: var(--color-ink-600);
}

.monday-pairs {
  margin-top: 0.5rem;
}

.monday-pair {
  display: grid;
  grid-template-columns: 4.5rem minmax(0, 1fr);
  gap: 0.75rem;
  align-items: center;
  min-height: 2.25rem;
  padding-block: 0.25rem;
  border-top: 1px solid var(--color-ink-100);
  font-size: 0.8125rem;
  line-height: 1.375rem;
}

.monday-pair dt {
  color: var(--color-ink-500);
}

.monday-pair dd {
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--color-ink-800);
}

.monday-preview-via {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--color-ink-600);
}

.monday-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding-inline: 0.5rem;
  border-radius: 9999px;
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
  color: var(--color-brand-700);
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1.5rem;
}

.monday-board {
  position: relative;
  overflow: hidden;
  padding: 1rem 1rem 0.25rem;
  border-radius: 0.875rem;
  border: 1px solid var(--color-ink-100);
  background: white;
  box-shadow: var(--shadow-sm);
}

.monday-board::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 3px;
  background: var(--color-brand-500);
}

.monday-board-table {
  width: 100%;
  margin-top: 0.5rem;
  border-collapse: collapse;
  text-align: start;
}

.monday-board-table th {
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--color-ink-100);
  color: var(--color-ink-600);
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1.25rem;
  text-align: start;
  vertical-align: bottom;
}

.monday-board-source {
  display: block;
  margin-top: 0.125rem;
  color: var(--color-ink-500);
  font-size: 0.75rem;
  font-weight: 400;
  line-height: 1rem;
}

.monday-board-source-key {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
}

.monday-board-table td {
  padding: 0.75rem;
  color: var(--color-ink-800);
  font-size: 0.8125rem;
  line-height: 1.5rem;
  vertical-align: middle;
  white-space: nowrap;
}

.monday-board-table th + th,
.monday-board-table td + td {
  border-inline-start: 1px solid var(--color-ink-100);
}

/* The blueprint is the page's main object, so it is a paper tile: a hairline
 * sheet whose top rule takes the action blue on hover and focus. */
.monday-file {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.875rem;
  min-height: 4.5rem;
  padding: 0.875rem 1rem;
  overflow: hidden;
  border-radius: 0.875rem;
  border: 1px solid var(--color-ink-100);
  background: white;
  color: inherit;
  text-decoration: none;
  transition:
    border-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out);
}

.monday-file::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 3px;
  background: var(--color-ink-100);
  transition: background-color var(--dur-fast) var(--ease-out);
}

.monday-file:hover {
  border-color: var(--color-brand-200);
  box-shadow: var(--shadow-sm);
}

.monday-file:hover::before,
.monday-file:focus-visible::before {
  background: var(--color-brand-500);
}

.monday-file:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.monday-file-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 0.75rem;
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
  color: var(--color-brand-600);
}

/* The file's name and facts are LTR runs; aligned to their end they sit
 * beside the icon well like the Hebrew around them. */
.monday-file-name {
  display: block;
  overflow-wrap: anywhere;
  text-align: end;
  color: var(--color-ink-900);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.25rem;
}

@media (min-width: 640px) {
  .monday-file-name {
    font-size: 0.8125rem;
  }
}

.monday-file-meta {
  display: block;
  margin-top: 0.125rem;
  color: var(--color-ink-600);
  font-size: 0.8125rem;
  line-height: 1.25rem;
  text-align: end;
}

.monday-file-cta {
  display: none;
  flex: none;
  color: var(--color-brand-700);
  font-size: 0.8125rem;
  font-weight: 600;
}

@media (min-width: 640px) {
  .monday-file-cta {
    display: inline;
  }
}

/* Definition rows: hairline-divided, the term above its explanation on a
 * phone and beside it from 640px. */
.monday-rows {
  border-block: 1px solid var(--color-ink-100);
}

.monday-row {
  display: grid;
  gap: 0.25rem;
  padding-block: 0.875rem;
}

.monday-row + .monday-row {
  border-top: 1px solid var(--color-ink-100);
}

.monday-row dt {
  font-weight: 600;
  color: var(--color-ink-900);
}

.monday-row dd {
  color: var(--color-ink-600);
}

@media (min-width: 640px) {
  .monday-row {
    grid-template-columns: 12rem minmax(0, 1fr);
    gap: 1.5rem;
  }
}

/* Number beside the title; on a phone everything below the title takes the
 * card's full width, from 640px it aligns under the title. */
.monday-step {
  display: grid;
  grid-template-columns: 2rem minmax(0, 1fr);
  column-gap: 0.875rem;
  row-gap: 0.625rem;
  align-items: start;
  padding: 1.125rem 1.125rem 1.25rem;
  border-radius: 0.875rem;
  border: 1px solid var(--color-ink-100);
  background: white;
}

.monday-step-body {
  display: contents;
}

.monday-step-number {
  grid-column: 1;
  grid-row: 1;
}

.monday-step-body > * {
  grid-column: 1 / -1;
}

.monday-step-body > h3 {
  grid-column: 2;
  grid-row: 1;
  align-self: center;
}

@media (min-width: 640px) {
  .monday-step-body > * {
    grid-column: 2;
  }
}

.monday-step-number {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: 9999px;
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
  color: var(--color-brand-700);
  font-size: 0.8125rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.monday-option {
  display: grid;
  align-content: start;
  gap: 0.5rem;
  padding: 1rem 1.125rem;
  border-radius: 0.875rem;
  border: 1px solid var(--color-ink-100);
  background: var(--color-surface-muted, #f8fbff);
}

/* What the reader will see on screen in another product: kept verbatim and
 * set apart from the sentence around it. Inline-block, so a label moves to
 * the next line whole instead of splitting across two, and still wraps
 * inside itself on a screen narrower than the label. */
.monday-ui {
  display: inline-block;
  max-width: 100%;
  padding: 0 0.375rem;
  border-radius: 0.375rem;
  background: var(--color-ink-50);
  box-shadow: inset 0 0 0 1px var(--color-ink-100);
  color: var(--color-ink-900);
  font-weight: 500;
  line-height: 1.5rem;
}

.monday-code {
  padding: 0.0625rem 0.3125rem;
  border-radius: 0.25rem;
  background: var(--color-ink-50);
  color: var(--color-ink-900);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
  font-size: 0.8125rem;
  white-space: nowrap;
}

/* A Hebrew prefix stays on the line of the Latin word it belongs to:
 * "ל-" stranded at a line end reads as a typo. */
.monday-keep {
  white-space: nowrap;
}

.monday-link {
  font-weight: 600;
  color: var(--color-brand-700);
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 4px;
  transition: text-decoration-thickness var(--dur-fast) var(--ease-out);
}

.monday-link:hover {
  text-decoration-thickness: 2px;
}

.monday-link:focus-visible {
  outline: 2px solid var(--color-brand-600);
  outline-offset: 2px;
  border-radius: 0.25rem;
}

@media (prefers-reduced-motion: reduce) {
  .monday-action,
  .monday-link,
  .monday-file,
  .monday-file::before {
    transition: none;
  }
}
</style>
