import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import {
  detectRepeatIntent,
  sharedCore,
  topicTokens,
  REPEAT_INTENT_MIN_ASKS,
  REPEAT_INTENT_MAX_RUN,
} from '~/lib/forms/ai-chat-repeat-intent'

/**
 * The fixtures below are synthetic, and deliberately so — the same rule
 * `evals/README.md` sets for the golden set. The conversation that motivated
 * this detector names a real person, a real company registration number and a
 * client's actual contract terms, so it cannot live in git.
 *
 * What is preserved is the *shape*, because the shape is the whole point:
 * an owner asking one discovery question, then re-asking it three more times at
 * increasing length as the answer fails to arrive, never repeating themselves
 * verbatim, with every turn leaving the form untouched.
 */

const nothingHappened = { role: 'assistant', content: 'הסבר כלשהו', changes: [] }

/** A run of asks with an assistant turn after each. */
const transcript = (asks: string[], replies: any[] = []) => (
  asks.flatMap((ask, index) => [
    { role: 'user', content: ask },
    replies[index] ?? nothingHappened,
  ])
)

/**
 * One question, asked four times, growing each time — the author adding context
 * rather than repeating, which is what people actually do when they are not
 * being understood.
 */
const STUCK_ON_PREFILL = [
  'אני רוצה לשלוח ללקוח קישור לטופס כשחלק מהשדות כבר מלאים מראש, והוא רק מאשר וחותם. יש אפשרות prefill דרך כתובת URL?',
  'כיצד אני יוצר קישור prefill לטופס הזה שבו השדה "סוג המנוי" מקבל מראש את הערך "מסלול כסף"? השדה כבר מוגדר כמושבת. תן לי הוראות מדויקות צעד אחר צעד, כולל איך למצוא את המזהה של השדה.',
  'אני נמצא כרגע בהגדרות של השדה "סוג המנוי" ואין שם שום מזהה — לא Key ולא Parameter. איפה בדיוק בממשק אני מוצא את המזהה שצריך בשביל prefill דרך כתובת ה-URL? אם הוא לא מוצג בממשק, תסביר איך בכל זאת בונים קישור כזה.',
  'אני לא מדבר על ערך קבוע ששמור בתבנית. אני רוצה שמערכת חיצונית תשלח לכל לקוח ערכים שונים לשדות של טופס קיים. עברתי על כל ההגדרות של השדה ואין שם Key, Parameter או מזהה כלשהו. איך מערכת חיצונית מעבירה ערכים דינמיים לשדות? יש endpoint שיוצר הגשה עם ערכים ממולאים, או רק prefill דרך URL?',
]

describe('detectRepeatIntent', () => {
  it('fires once an author has asked the same thing three times to no effect', () => {
    const stuck = detectRepeatIntent(transcript(STUCK_ON_PREFILL.slice(0, 3)))

    expect(stuck).not.toBeNull()
    expect(stuck!.asks).toBe(3)
  })

  it('holds off while the author is still only on their second attempt', () => {
    // Two is an ordinary rephrase. Interrupting there would be noise on a
    // conversation that is going perfectly well.
    expect(detectRepeatIntent(transcript(STUCK_ON_PREFILL.slice(0, 2)))).toBeNull()
  })

  it('recognises the intent even though no two asks are worded alike', () => {
    // This is the property the first implementation failed. Each ask restates
    // the question at greater length, so any similarity ratio with a
    // message-sized denominator falls as the author tries harder. Guard the
    // fact that these four share almost no wording, or the fixture could drift
    // into being trivially repetitive and the test would stop meaning anything.
    const [first, last] = [STUCK_ON_PREFILL[0], STUCK_ON_PREFILL[3]]
    const overlap = sharedCore([first, last]).length
    const smaller = Math.min(topicTokens(first).size, topicTokens(last).size)

    expect(overlap / smaller).toBeLessThan(0.4)
    expect(detectRepeatIntent(transcript(STUCK_ON_PREFILL))).not.toBeNull()
  })

  it('reports what the asks had in common, not just that they were similar', () => {
    const stuck = detectRepeatIntent(transcript(STUCK_ON_PREFILL))

    expect(stuck!.core).toContain('prefill')
  })

  it('carries the fullest attempt rather than the most recent one', () => {
    // By the third try authors have often stopped explaining and started
    // repeating a shortened version. Whoever picks this up needs the message
    // that says the most.
    const stuck = detectRepeatIntent(transcript(STUCK_ON_PREFILL))
    const longest = [...STUCK_ON_PREFILL].sort((a, b) => b.length - a.length)[0]

    expect(stuck!.question).toBe(longest)
  })

  it('stays quiet when three different questions each got an answer', () => {
    // Answers change nothing, so on the no-change signal alone this is
    // indistinguishable from being stuck. The topic core is what separates them.
    expect(detectRepeatIntent(transcript([
      'איך אני משנה את הצבע של כפתור השליחה?',
      'אפשר להוסיף שדה להעלאת קובץ?',
      'מה קורה אם מישהו שולח את הטופס פעמיים?',
    ]))).toBeNull()
  })

  it('stays quiet on three different questions that happen to share the domain words', () => {
    // Every question in a form builder contains "form" and "field". A core made
    // only of those says nothing more than which product we are in.
    //
    // These three are phrased identically apart from the verb, so they really
    // do reduce to `{שדה, טופס}` and nothing else — which is the only way to
    // exercise the rule rather than have the test pass on an accident of
    // stemming. Verified by breaking `coreIsSpecific` and watching this fail.
    expect(detectRepeatIntent(transcript([
      'אפשר לשכפל שדה בטופס?',
      'אפשר להסתיר שדה בטופס?',
      'אפשר להזיז שדה בטופס?',
    ]))).toBeNull()
  })

  it('stays quiet on three different questions that share only loose phrasing', () => {
    // "דרך" and its neighbours are how people phrase any question at all. If
    // they counted as topic, every politely-worded conversation would look like
    // one repeated ask.
    expect(detectRepeatIntent(transcript([
      'יש דרך לשכפל שדה בטופס?',
      'יש דרך להסתיר שדה בטופס?',
      'יש דרך להזיז שדה בטופס?',
    ]))).toBeNull()
  })

  it('stays quiet on three different questions worded freely', () => {
    expect(detectRepeatIntent(transcript([
      'איך מוסיפים שדה חדש לטופס?',
      'איך מוחקים שדה מהטופס?',
      'איך משנים את הסדר של השדות בטופס?',
    ]))).toBeNull()
  })

  it('stays quiet when only a single word connects three different questions', () => {
    // One shared term is the weakest evidence there is, and the stemmer is
    // deliberately crude — it strips a leading letter by rule, not by
    // dictionary, so it does produce the odd artifact. Two independent terms
    // have to line up before this is worth interrupting anyone over.
    //
    // These three are a normal exploration of payments, not one question asked
    // three times. They share exactly `{תשלום}`.
    expect(detectRepeatIntent(transcript([
      'איך אני מגדיר תשלום בטופס?',
      'אפשר לקבל תשלום גם באמצעות ביט?',
      'התשלום נכשל אצל אחד הלקוחות, למה?',
    ]))).toBeNull()
  })

  it('stops counting once an edit actually landed', () => {
    // The conversation recovered on the most recent turn. Whatever came before
    // it, an author who just got what they asked for is not stuck now.
    const recovered = [
      nothingHappened,
      nothingHappened,
      nothingHappened,
      { role: 'assistant', changes: [{ id: 'a' }] },
    ]

    expect(detectRepeatIntent(transcript(STUCK_ON_PREFILL, recovered))).toBeNull()
  })

  it.each(['refused', 'rename_too_long'])('does not count %s receipts as successful edits', (type) => {
    const replies = STUCK_ON_PREFILL.map(() => ({ role: 'assistant', changes: [{ type }] }))
    expect(detectRepeatIntent(transcript(STUCK_ON_PREFILL, replies))).not.toBeNull()
  })

  it('counts generated-but-stale results as fruitless rather than applied', () => {
    const replies = STUCK_ON_PREFILL.map(() => ({
      role: 'assistant',
      applicationStatus: 'stale',
      execution: { status: 'changed', counts: { applied: 1 } },
      changes: [],
    }))
    expect(detectRepeatIntent(transcript(STUCK_ON_PREFILL, replies))).not.toBeNull()
  })

  it('still fires when the successful edit was several asks ago', () => {
    // Getting one thing done does not settle the question they have been
    // asking since. Only the unbroken tail counts, and here it is three long.
    const early = [
      { role: 'assistant', changes: [{ id: 'a' }] },
      nothingHappened,
      nothingHappened,
      nothingHappened,
    ]

    expect(detectRepeatIntent(transcript(STUCK_ON_PREFILL, early))).not.toBeNull()
  })

  it('does not count a turn that is waiting on the author to confirm', () => {
    const replies = [nothingHappened, nothingHappened, nothingHappened, {
      role: 'assistant',
      confirmation: { id: 'pending' },
    }]

    expect(detectRepeatIntent(transcript(STUCK_ON_PREFILL, replies))).toBeNull()
  })

  it('counts a turn that failed outright', () => {
    // An error leaves the author exactly where a useless answer does, and is if
    // anything a stronger signal that they need a person.
    const failed = STUCK_ON_PREFILL.slice(0, 3).map(() => ({
      role: 'assistant',
      failed: true,
      changes: [],
    }))

    expect(detectRepeatIntent(transcript(STUCK_ON_PREFILL.slice(0, 3), failed))).not.toBeNull()
  })

  it('ignores an ask that has not been answered yet', () => {
    const pending = [
      ...transcript(STUCK_ON_PREFILL.slice(0, 2)),
      { role: 'user', content: STUCK_ON_PREFILL[2] },
    ]

    expect(detectRepeatIntent(pending)).toBeNull()
  })

  it('survives transcripts that are empty or malformed', () => {
    expect(detectRepeatIntent([])).toBeNull()
    expect(detectRepeatIntent(null as any)).toBeNull()
    expect(detectRepeatIntent([{ role: 'user' }, { role: 'assistant' }] as any)).toBeNull()
  })

  it('needs three asks by default', () => {
    expect(REPEAT_INTENT_MIN_ASKS).toBe(3)
  })

  it('does not walk further back than it has to', () => {
    // This recomputes on every change to the transcript. A long unhappy
    // conversation would otherwise re-read its whole history each time, and
    // "you have asked twenty times" is no more useful than "you have asked
    // eight".
    const many = Array.from({ length: 20 }, (_, index) => (
      `${STUCK_ON_PREFILL[1]} (ניסיון ${index})`
    ))
    const stuck = detectRepeatIntent(transcript(many))

    expect(stuck!.asks).toBe(REPEAT_INTENT_MAX_RUN)
  })

  it('widens to cover every ask that shares the subject', () => {
    // Three is when it speaks up, not the most it can describe. Support should
    // see how long this has been going on.
    //
    // It reaches four here rather than all five: the opening ask states the
    // goal in the author's own words and shares only one term with the rest,
    // so the run stops where the subject stops being provably the same. That is
    // the intended behaviour — the alternative is claiming a connection the
    // words do not support.
    const stuck = detectRepeatIntent(transcript([
      ...STUCK_ON_PREFILL,
      STUCK_ON_PREFILL[2],
    ]))

    expect(stuck!.asks).toBeGreaterThan(REPEAT_INTENT_MIN_ASKS)
    expect(stuck!.asks).toBeLessThanOrEqual(STUCK_ON_PREFILL.length + 1)
  })
})

describe('topicTokens', () => {
  it('treats a Hebrew noun the same however it is prefixed', () => {
    // "טופס", "לטופס", "בטופס" and "הטופס" are one noun wearing four hats.
    // Without this an author writing naturally reads as changing the subject.
    for (const form of ['לטופס', 'בטופס', 'הטופס', 'מטופס']) {
      expect(topicTokens(form)).toContain('טופס')
    }
  })

  it('drops the function words that every sentence contains', () => {
    const tokens = topicTokens('אני רוצה לדעת מה אפשר לעשות עם זה')

    // Nothing here identifies a topic, so none of it should survive to be
    // matched against another message. "לדעת" reduces to a stem that is not on
    // the list, which is the accepted cost of stemming by rule rather than by
    // dictionary — it is applied identically to both sides of a comparison, so
    // it cannot make two different messages look alike.
    for (const noise of ['אני', 'רוצה', 'אפשר', 'לעשות']) {
      expect(tokens).not.toContain(noise)
    }
  })

  it('does not fuse words across punctuation or URLs', () => {
    const tokens = topicTokens('ראיתי ב-https://formy.co.il/docs את ההסבר')

    expect(tokens).toContain('docs')
    expect(tokens).toContain('https')
  })

  it('ignores niqqud, which the author cannot see', () => {
    expect(topicTokens('שָׂדֶה')).toEqual(topicTokens('שדה'))
  })
})

/**
 * How the signal reaches the author.
 *
 * Source reads rather than a mount, matching `ai-chat-modal-mobile`: the
 * failure mode here is a class or a condition being changed back, not
 * behaviour. The detector is unit-tested above; this is about the offer
 * arriving quietly and in a place that does not move anything.
 */
const MODAL = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/form-components/AiFormChatModal.vue'),
  'utf8',
)

const repeatIntentBlock = MODAL.slice(
  MODAL.indexOf('data-testid="ai-chat-repeat-intent"') - 900,
  MODAL.indexOf('data-testid="ai-chat-repeat-intent-support"') + 200,
)

describe('the offer of a person', () => {
  it('is wired to the detector rather than to a guess', () => {
    expect(MODAL).toContain("from '~/lib/forms/ai-chat-repeat-intent'")
    expect(MODAL).toContain('detectRepeatIntent(messages.value)')
  })

  it('lives in the transcript, so showing it moves nothing', () => {
    // The author was explicit about this after an earlier attempt: a warning
    // that pushes the composer down the screen reads as something breaking.
    // Inside the message list it scrolls with the conversation like any other
    // line, and the box they are typing in stays where it was.
    const transcript = MODAL.slice(MODAL.indexOf('v-for="message in messages"'))
    expect(transcript.indexOf('ai-chat-repeat-intent')).toBeGreaterThan(-1)
    expect(transcript.indexOf('ai-chat-repeat-intent'))
      .toBeLessThan(transcript.indexOf('<!-- Composer -->'))
  })

  it('is muted, not an alarm', () => {
    // No amber, no red, no border, no filled panel. It is a sentence.
    expect(repeatIntentBlock).toContain('text-ink-500')
    expect(repeatIntentBlock).not.toMatch(/\b(bg|text|border|ring)-(red|amber|orange|yellow)-\d/)
  })

  it('goes quiet while the author is already trying again', () => {
    expect(repeatIntentBlock).toContain('v-if="repeatIntent && !isRunning"')
  })

  it('hands support the question instead of making them ask for it', () => {
    expect(MODAL).toContain('buildSupportMailto(repeatIntent.value?.question)')
    expect(MODAL).toContain('support_body_asked')
  })

  it('caps what it puts in a mailto', () => {
    // A mailto past roughly 2,000 characters is truncated by several Windows
    // handlers, and what they drop is the tail — where the link is. An
    // uncapped prompt is the easiest way to lose it.
    expect(MODAL).toContain('MAX_QUESTION_IN_MAIL')
  })

  it('reports itself once per run, so the number can be trusted', () => {
    expect(MODAL).toContain("logEvent('ai_chat_repeat_intent'")
    expect(MODAL).toContain('if (asks <= reportedRepeatIntent) return')
  })

  it('does not count a turn the author stopped themselves', () => {
    // Both stop paths flag the message, and the detector reads the flag.
    expect(MODAL.match(/failed: true, cancelled: true/g)?.length).toBe(2)
  })

  it('says the same thing in both languages, and blames itself in neither', () => {
    for (const [name, pack] of [['he', he], ['en', en]] as const) {
      const copy = (pack as any).editor.ai_chat

      for (const key of ['repeat_intent', 'repeat_intent_action', 'support_body_asked']) {
        expect(copy[key], `${name}.${key}`).toBeTruthy()
      }

      // The mail template has to keep every placeholder the builder fills, or
      // support receives a message with a gap where the form name should be.
      for (const token of ['{form}', '{url}', '{question}']) {
        expect(copy.support_body_asked, `${name} support_body_asked`).toContain(token)
      }
    }
  })

  it('does not tell the author they did something wrong', () => {
    // These owners are not technical. "You keep asking the same thing" reads
    // as a reprimand for failing to phrase it properly, when the reason the
    // question went unanswered four times was that our answer did not exist.
    expect(he.editor.ai_chat.repeat_intent).toContain('שלנו')
    expect(en.editor.ai_chat.repeat_intent).toMatch(/our side/i)
  })
})
