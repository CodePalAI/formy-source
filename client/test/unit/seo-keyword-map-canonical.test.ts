import { describe, expect, it } from 'vitest'

import keywordMap from '../../data/seo/keyword-map.json'

// De-cannibalization guard (SEO plan row 93): every keyword in the keyword map
// must resolve to a SINGLE canonical target. Two posts/pages claiming the same
// query is internal cannibalization that splits authority and caps rankings.
//
// The guard checks single-ownership at three levels of strictness, because
// Google treats these as the SAME query even though they are different strings:
//   1. exact      — the literal trimmed keyword.
//   2. tight      — case / niqqud / quotes (gershayim) / punctuation / whitespace
//                   insensitive (e.g. "pdf" === "PDF").
//   3. token-set  — the same set of words in any order, final-letters folded
//                   (e.g. "ההבדל בין חתימה אלקטרונית לדיגיטלית" === the reverse).
//
// Known, intentionally-tracked exceptions live in the allowlist below. Each must
// reference the task that owns resolving it so the exception is removed once that
// task de-cannibalizes the keyword (do NOT add signature-cluster keywords here).
// Empty on purpose. The last entry, 'יצירת טופס דיגיטלי', was resolved on
// 2026-08-15: it was mapped both to /blog/how-to-create-a-form (informational)
// and to /solutions/digital-forms (transactional), and GSC showed four URLs
// splitting 622 impressions on it for zero clicks. It now belongs solely to the
// transactional digital-forms cluster. Adding to this list again is allowed, but
// only with the task that will remove it named alongside the keyword.
const MULTI_TARGET_ALLOWLIST = new Set<string>([])

const HEBREW_NIQQUD = /[\u0591-\u05C7]/g
const FINAL_LETTERS: Record<string, string> = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' }

// Same query regardless of case / niqqud / gershayim+quotes / punctuation /
// collapsed whitespace. These differences never change the searched query.
const tightKey = (raw: string): string =>
  raw
    .replace(HEBREW_NIQQUD, '')
    .toLowerCase()
    .replace(/["'״׳`’‘“”\-–—_.,/()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

// Tight key reduced to a sorted set of words (final letters folded) — catches
// word-order and repeated-word variants of the same query.
const tokenSetKey = (raw: string): string =>
  [
    ...new Set(
      tightKey(raw)
        .split(' ')
        .map((word) => [...word].map((ch) => FINAL_LETTERS[ch] ?? ch).join(''))
        .filter(Boolean),
    ),
  ]
    .sort()
    .join(' ')

const allowByKey = (keyFn: (raw: string) => string): Set<string> =>
  new Set([...MULTI_TARGET_ALLOWLIST].map(keyFn))

// Group every keyword by a normalization key and return the buckets that resolve
// to more than one distinct target (outside the documented allowlist).
const cannibalizedOffenders = (keyFn: (raw: string) => string, allow: Set<string>): string[] => {
  const byKey = new Map<string, { keywords: Set<string>; targets: Set<string> }>()
  for (const cluster of keywordMap.clusters) {
    for (const entry of cluster.keywords ?? []) {
      const trimmed = entry.keyword.trim()
      const key = keyFn(trimmed)
      if (!byKey.has(key)) byKey.set(key, { keywords: new Set(), targets: new Set() })
      const bucket = byKey.get(key)!
      bucket.keywords.add(trimmed)
      bucket.targets.add(entry.target)
    }
  }

  const offenders: string[] = []
  for (const [key, { keywords, targets }] of byKey) {
    if (targets.size > 1 && !allow.has(key)) {
      offenders.push(`${[...keywords].join(' / ')} -> ${[...targets].join(' | ')}`)
    }
  }
  return offenders
}

const targetsByKeyword = new Map<string, Set<string>>()
for (const cluster of keywordMap.clusters) {
  for (const entry of cluster.keywords ?? []) {
    const keyword = entry.keyword.trim()
    if (!targetsByKeyword.has(keyword)) targetsByKeyword.set(keyword, new Set())
    targetsByKeyword.get(keyword)!.add(entry.target)
  }
}

describe('keyword-map canonical targets (de-cannibalization)', () => {
  it('maps each exact keyword to exactly one canonical target (outside the allowlist)', () => {
    const offenders = cannibalizedOffenders((raw) => raw, MULTI_TARGET_ALLOWLIST)
    expect(offenders, `cannibalized keywords (exact):\n${offenders.join('\n')}`).toEqual([])
  })

  it('maps each case/niqqud/punctuation variant to one target (effective cannibalization)', () => {
    // e.g. "חתימה על מסמך pdf חינם" and "חתימה על מסמך PDF חינם" are one query.
    const offenders = cannibalizedOffenders(tightKey, allowByKey(tightKey))
    expect(offenders, `cannibalized keywords (case/niqqud/punctuation):\n${offenders.join('\n')}`).toEqual([])
  })

  it('maps each word-order variant of a query to one target (effective cannibalization)', () => {
    // e.g. "ההבדל בין חתימה אלקטרונית לחתימה דיגיטלית" and the reverse order.
    const offenders = cannibalizedOffenders(tokenSetKey, allowByKey(tokenSetKey))
    expect(offenders, `cannibalized keywords (word order):\n${offenders.join('\n')}`).toEqual([])
  })

  it('keeps the head term "חתימה דיגיטלית" pointed at the digital-signature hub', () => {
    const targets = targetsByKeyword.get('חתימה דיגיטלית')
    expect(targets).toBeDefined()
    expect([...(targets ?? [])]).toEqual(['/features/digital-signature'])
  })

  it('has no duplicate cluster ids', () => {
    const ids = keywordMap.clusters.map((cluster) => cluster.id)
    const duplicates = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))]
    expect(duplicates, `duplicate cluster ids: ${duplicates.join(', ')}`).toEqual([])
  })

  // Board row 32. client/scripts/seo/gsc-baseline.mjs attributes traffic with
  // "a cluster owns its primaryTarget plus every distinct target its keywords
  // point at". A URL sitting under two clusters therefore makes cluster-level
  // impressions ambiguous, and the baseline records the overlap rather than
  // silently assigning the traffic to whichever cluster sorts first. Keep every
  // URL in exactly one cluster so cluster reporting stays a usable input to
  // consolidation decisions. Fixing an offender means moving the stray keyword
  // into the cluster that owns its target — not changing the target, which is a
  // separate editorial decision guarded by the tests above.
  it('claims each target URL in exactly one cluster (unambiguous cluster reporting)', () => {
    const clustersByPath = new Map<string, string[]>()
    for (const cluster of keywordMap.clusters) {
      const owned = new Set<string>([cluster.primaryTarget])
      for (const entry of cluster.keywords ?? []) owned.add(entry.target)
      for (const path of owned) {
        if (!clustersByPath.has(path)) clustersByPath.set(path, [])
        clustersByPath.get(path)!.push(cluster.id)
      }
    }
    const offenders = [...clustersByPath]
      .filter(([, ids]) => ids.length > 1)
      .map(([path, ids]) => `${path} -> ${[...ids].sort().join(' | ')}`)
    expect(offenders, `URLs claimed by more than one cluster:\n${offenders.join('\n')}`).toEqual([])
  })

  it('does not regress the allowlist into a silent dumping ground', () => {
    // If an allowlisted keyword has been de-cannibalized (now single-target), it
    // must be removed from the allowlist so the guard stays honest.
    for (const keyword of MULTI_TARGET_ALLOWLIST) {
      const targets = targetsByKeyword.get(keyword)
      expect(
        (targets?.size ?? 0) > 1,
        `"${keyword}" is allowlisted but no longer cannibalized — remove it from MULTI_TARGET_ALLOWLIST`,
      ).toBe(true)
    }
  })
})
