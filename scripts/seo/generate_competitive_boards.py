#!/usr/bin/env python3
"""Generate the two competitive/organic SEO ticket boards.

Each row is a self-contained brief for an agent that will research, write and
ship one page. The rich columns exist because the agent picking a row gets
*only that row* — it must not have to re-derive the competitor evidence.

Regenerate with:  python3 scripts/seo/generate_competitive_boards.py

Board rows are intentionally verbose. Competitor facts carry a verification
date; re-verify before publishing (see docs/competitive/positioning-and-claims.md).
"""

import csv
import pathlib

OUT_DIR = pathlib.Path(__file__).resolve().parents[2] / "docs" / "seo"

FIELDS = [
    "id",
    "status",
    "priority",
    "cluster",
    "intent",
    "title",
    "description",
    "context",
    "seen_on_competitors",
    "urls",
    "target_url",
    "primary_keyword",
    "secondary_keywords",
    "differentiator",
    "proof_points",
    "cta",
    "internal_links",
    "success_metric",
    "effort",
    "notes",
]

# Reusable evidence blocks — every price verified 2026-08-13, ex-VAT where stated.
EV_TOFSY = (
    "Tofsy plan matrix (verified 2026-08-13): Free 8 / Lite 150 / Basic 1,000 / Pro 2,500 "
    "signed forms per year; 3/5/25/50 templates; 30/30/30/unlimited fields; "
    "30MB/100MB/512MB/1GB storage; sub-users 0/0/2/4. Prices ILS 34.90 / 59.90 / 99.90 per month. "
    "NOTE: this matrix is numerically identical to Formy's own plans.php — see "
    "docs/competitive/landscape-israel.md before writing anything about limits."
)
EV_EASY2SIGN = (
    "easy2sign (verified 2026-08-13): ILS 29 = 25 docs/MONTH, ILS 49 = 100/mo (1 sub-user), "
    "ILS 125 = 250/mo (3 sub-users). Unlimited templates and contacts, WhatsApp send, "
    "ID-photo identity verification, signing rounds. At the same ILS 29 headline they give ~2x "
    "Formy's annual volume and no template cap."
)
EV_2SIGN = (
    "2SIGN (verified 2026-08-13): ILS 35 / 71 / 158 per month on annual billing for 25 / 100 / 250 "
    "sends per month; 1/20/30 templates; 0/2/3 sub-users; 50/1,000/2,500 contacts; monthly balance "
    "resets. Prices explicitly exclude VAT."
)
EV_IFORMS = (
    "iForms (verified 2026-08-13): meters PER TEMPLATE with unlimited signatures, sends, users and "
    "storage. Basic ILS 50 (1 template) up to ILS 1,500 (unlimited). 'Flow' (multi-step / signing "
    "rounds) ILS 150 to ILS 1,750. Structurally beats any volume meter for a high-volume, "
    "few-template buyer. Claims Israeli secure-signature properties (SMS OTP, change detection, "
    "timestamps)."
)
EV_ISIGN = "iSign (verified 2026-08-13): ILS 49 = 30 docs / 1 user; ILS 129 = 100 / 3; ILS 389 = 500 / 10."
EV_POWERDOC = "PowerDoc (verified 2026-08-13): ILS 350/yr for 200 sends; ILS 564 / 360; ILS 1,068 / 840. Sells WhatsApp credits separately."

EV_FORMY_META = (
    "Formy's meter counts a signed submission as 1, plus 1 per additional participant routed to "
    "SIGN (FormSubmissionParticipant::scopeConsumingQuota). Participants routed to APPROVE and CC "
    "recipients are FREE. Unsigned responses are unlimited on every tier. No competitor advertises "
    "either fact."
)
EV_FORMY_EVIDENCE = (
    "Formy ships a hash-chained tamper-evident audit trail, a per-signer intent-to-sign consent "
    "record, a completion certificate covering the whole approval chain, and a public verification "
    "page. Israeli rivals assert 'legal validity' and show nothing verifiable."
)
EV_CLAIMS = (
    "CLAIMS GUARD — read docs/competitive/positioning-and-claims.md first. Do NOT claim "
    "'חתימה מאושרת' or 'מאובטחת' or eIDAS QES (SealProvider defaults to NullSealProvider; the legal "
    "opinion in docs/signing-legal-signoff.md is still open). Do NOT say Formy sends WhatsApp "
    "(customer WhatsApp is not provisioned). SMS claims follow positioning-and-claims §3: Lite and up, "
    "monthly credits, recorded recipient permission, no scheduled reminders. A one-time code, by email "
    "or SMS, never verifies identity. scripts/check-commercial-claims.sh fails the build on these."
)

CTA_COMPARE = (
    "Primary CTA: 'התחילו בחינם' to /register?ref=compare_<slug>. Secondary CTA mid-page after the "
    "comparison table: 'לבדוק את המסלולים' to /pricing. Add a third contextual CTA in the FAQ."
)
CTA_FEATURE = (
    "Primary CTA: 'ליצור טופס חתימה בחינם' to /register?ref=<slug>. Secondary: link to the live "
    "template or tool that proves the claim on the page."
)

# --------------------------------------------------------------------------
# BOARD 1 — competitor-attack SEO
# --------------------------------------------------------------------------

COMPETITOR_ROWS = []


def crow(**kw):
    row = {f: "" for f in FIELDS}
    row["status"] = "todo"
    row.update(kw)
    COMPETITOR_ROWS.append(row)


# --- A. Head-to-head comparison pages against Israeli rivals ---------------
ISRAELI_COMPARISONS = [
    (
        "tofsy",
        "Tofsy",
        "טופסי",
        EV_TOFSY,
        "https://tofsy.co.il/ ; https://my.tofsy.co.il/",
        "The single most important comparison page on the site. Tofsy is the closest positional rival "
        "and the plan matrix Formy was originally anchored to. Lead with what Tofsy does not have: AI "
        "form generation, hash-chained evidence, a public verification page, bulk send, and the "
        "Zapier/Make/Sheets/Slack/Notion/Monday integration estate. Do NOT lead with price — we are "
        "cheaper per tier but the volume story is close, and the product-depth story is decisive.",
        "high",
    ),
    (
        "easy2sign",
        "easy2sign",
        "איזי2סיין",
        EV_EASY2SIGN,
        "https://easy2sign.co.il/",
        "The hardest price comparison we face: same ILS 29 entry, more monthly volume, no template cap. "
        "Do not pretend otherwise — win on the form builder (they are a document tool, we build the "
        "form that produces the document), on AI generation, on the evidence chain, and on unlimited "
        "unsigned responses. Be explicit that their volume is monthly and ours is annual so the reader "
        "trusts the page; a comparison page that hides an unfavourable number gets dismantled in "
        "reviews and loses the sale anyway.",
        "high",
    ),
    (
        "2sign",
        "2SIGN",
        "2סיין",
        EV_2SIGN,
        "https://www.2sign.co.il/pricing/",
        "2SIGN meters contacts (50 / 1,000 / 2,500) and templates (1 / 20 / 30). Formy meters neither. "
        "That is the whole page: they charge you for your own address book and for each document type "
        "you want to reuse. Also note their prices exclude VAT — state Formy's VAT basis explicitly so "
        "the comparison is honest.",
        "high",
    ),
    (
        "iforms",
        "iForms",
        "איי-פורמס",
        EV_IFORMS,
        "https://iforms.co.il/",
        "Structurally the most dangerous rival for high-volume buyers: unlimited signatures, priced per "
        "template. A buyer sending 5,000 documents from 3 templates genuinely pays less there. Target "
        "the opposite buyer — many form types, variable volume, needs a real form builder — and be "
        "honest about where iForms wins. Their 'Flow' tier (ILS 150-1,750) is what they charge for "
        "multi-step signing rounds; Formy includes signing rounds on EVERY tier including Free. That is "
        "the headline.",
        "high",
    ),
    (
        "isign",
        "iSign",
        "איי-סיין",
        EV_ISIGN,
        "https://isign.co.il/",
        "Seat-heavy ladder (1/3/10 users) at a high per-document rate (ILS 1.63 / 1.29 / 0.78 per doc). "
        "Formy Pro is ILS 0.48 today. Straight value comparison, plus the form builder and AI.",
        "medium",
    ),
    (
        "powerdoc",
        "PowerDoc",
        "פאוור-דוק",
        EV_POWERDOC,
        "https://powerdoc.co.il/",
        "Annual-only send bundles and separately-sold WhatsApp credits. Compare total cost of ownership "
        "including the credit packs, and contrast with Formy's included email delivery.",
        "medium",
    ),
    (
        "docusign",
        "DocuSign",
        "דוקיוסיין",
        "DocuSign Personal is 5 envelopes/month; Standard and Business Pro are per-user (roughly "
        "USD 25-40/user/month) and still meter envelopes. Hebrew/RTL support is interface-level, not "
        "document-authoring level; there is no Israeli invoicing integration.",
        "https://www.docusign.com/pricing",
        "The brand every Israeli buyer names first. Angle: priced in USD per seat for a market that "
        "buys per team; no Hebrew-first form building; no Morning/חשבונית ירוקה; envelope caps on top "
        "of seat fees. Formy is a Hebrew-first form builder with signing included, billed in shekels.",
        "high",
    ),
    (
        "adobe-sign",
        "Adobe Acrobat Sign",
        "אדובי סיין",
        "Adobe Acrobat Sign for teams is per-license with transaction limits; enterprise pricing is "
        "quote-based. Strong PDF pedigree, weak Hebrew form authoring, no Israeli billing integrations.",
        "https://www.adobe.com/acrobat/business/sign.html",
        "Positions against the 'we already have Adobe' objection. Angle: Acrobat Sign starts from a PDF "
        "you already made; Formy starts from a Hebrew form you build in minutes and produces the signed "
        "document as an output. Different job.",
        "medium",
    ),
    (
        "comsign",
        "Comsign / ComSignTrust",
        "קומסיין",
        "Comsign is a licensed Israeli certification authority (גורם מאשר) issuing certificates for "
        "חתימה אלקטרונית מאושרת. Different product category, not a form builder.",
        "https://www.comsign.co.il/",
        "NOT a competitor page — a clarification page that captures high-intent 'איזו חתימה אני צריך' "
        "traffic. Explain the three legal tiers honestly, say plainly when a certified signature from a "
        "licensed authority is required (and that Formy does not issue one), and position Formy for the "
        "very large majority of business documents that do not need it. This page builds trust and will "
        "outrank thin competitor pages that blur the tiers. Read positioning-and-claims.md twice.",
        "high",
    ),
]

for slug, name, he_name, evidence, urls, angle, prio in ISRAELI_COMPARISONS:
    crow(
        id=f"CMP-{slug.upper().replace('-', '')}",
        priority=prio,
        cluster="comparison-israel",
        intent="commercial-investigation",
        title=f"Build a Formy vs {name} comparison page",
        description=(
            f"Create /compare/{slug} — a full Hebrew comparison page for Formy vs {name}. Follow the "
            "structure of the existing pages in client/data/seo/comparison-pages.js and "
            "client/pages/compare/[slug].vue: intro, at-a-glance table, per-dimension sections "
            "(form building, signing, limits, pricing, Hebrew/RTL, integrations, support), an honest "
            "'when to choose them' section, and an FAQ block that feeds FAQPage JSON-LD. Every "
            "competitor number must be re-verified on their live pricing page on the day you write, "
            "and the page must carry a visible 'last verified' date."
        ),
        context=(
            f"{angle}\n\nFORMY META ADVANTAGE: {EV_FORMY_META}\n\nEVIDENCE CHAIN: {EV_FORMY_EVIDENCE}\n\n{EV_CLAIMS}"
        ),
        seen_on_competitors=evidence,
        urls=urls,
        target_url=f"/compare/{slug}",
        primary_keyword=f"{he_name} חלופה",
        secondary_keywords=(
            f"{he_name} מחירים; {he_name} ביקורת; Formy מול {he_name}; "
            f"{name} alternative Israel; מערכת חתימה דיגיטלית {he_name}"
        ),
        differentiator=(
            "Hebrew-first form builder + signing in one product; signing rounds on every tier including "
            "Free; hash-chained evidence with a public verification page; AI form generation; approvals "
            "and CC do not consume quota; unlimited unsigned responses; Morning/חשבונית ירוקה."
        ),
        proof_points=(
            "Link to the live /tools/signature-verification page as proof of the evidence chain. Link to "
            "a real template. Show the actual plan matrix from /pricing rather than restating numbers."
        ),
        cta=CTA_COMPARE,
        internal_links=(
            "/features/digital-signature ; /features/send-for-signature ; /features/hebrew-rtl-forms ; "
            "/pricing ; /compare (index) ; and reciprocal links from the other /compare pages"
        ),
        success_metric=(
            f"Rank top-3 for '{he_name} חלופה' and page-1 for '{he_name} מחירים' within 90 days; "
            ">=3% CTR from the comparison cluster; >=2% visit-to-signup on the page."
        ),
        effort="L",
        notes=(
            "Add the slug to client/data/seo/comparison-pages.js — the route, sitemap and internal "
            "linking all derive from that file. Nominative use of the competitor mark only: no logos, "
            "no copied copy. This is the highest-commercial-intent cluster on the site and currently "
            "has ZERO Israeli coverage — all 8 existing comparison pages target global form builders."
        ),
    )

# --- B. Feature pages where competitors have content and we do not ---------
FEATURE_GAPS = [
    (
        "signing-rounds",
        "סבב חתימות מרובה משתתפים",
        "/features/signing-rounds",
        "סבב חתימות",
        "חתימה של כמה אנשים על מסמך; חתימות בטור; חתימה מקבילה; ניתוב חתימות",
        "iForms sells multi-step signing as a separate 'Flow' product line at ILS 150-1,750/month. "
        "easy2sign and 2SIGN both advertise signing rounds as a paid-tier feature. Tofsy has no "
        "equivalent.",
        "https://iforms.co.il/ ; https://easy2sign.co.il/ ; https://www.2sign.co.il/pricing/",
        "Formy includes sequential AND parallel signing rounds on EVERY tier, including Free, with 5 "
        "steps (api/config/plans.php: signing_flows => true and max_signing_steps => 5 on all tiers). "
        "Competitors charge a premium tier for this. It is the strongest 'we give away what they sell' "
        "story we have, and there is currently no page targeting it.",
        "high",
    ),
    (
        "signature-evidence",
        "שרשרת ראיות ואימות מסמך חתום",
        "/features/signature-evidence",
        "אימות מסמך חתום",
        "שרשרת ראיות חתימה; מסמך חתום לא ניתן לשינוי; תעודת השלמה; איך יודעים שמסמך לא שונה",
        "Every Israeli rival asserts 'תוקף משפטי' / 'legal validity' in marketing copy; none publishes "
        "a verification surface a reader can actually use.",
        "https://tofsy.co.il/ ; https://easy2sign.co.il/ ; https://iforms.co.il/",
        "Formy has a hash-chained tamper-evident audit trail, per-signer intent-to-sign consent records, "
        "a completion certificate and a LIVE public verification page at /tools/signature-verification. "
        "Show it, do not assert it. This page should be the most technically credible signature content "
        "in Hebrew on the internet — that is achievable because the bar is currently very low.",
        "high",
    ),
    (
        "identity-verification",
        "אימות זהות של החותם",
        "/features/signer-identity-verification",
        "אימות זהות חותם",
        "קוד אימות חד פעמי חתימה; איך מוודאים מי חתם; זיהוי חותם במסמך דיגיטלי",
        "easy2sign and 2SIGN use ID-photo capture. iForms claims SMS OTP. All treat identity "
        "verification as a headline trust feature.",
        "https://easy2sign.co.il/ ; https://www.2sign.co.il/ ; https://iforms.co.il/",
        "Formy checks signers with a one-time code. CRITICAL: the code shows access to a mailbox or "
        "phone, not identity. It is emailed, and goes by SMS only from Lite, on a step set to SMS, to a "
        "number with recorded permission (SignerIdentityVerifier). "
        "scripts/check-commercial-claims.sh explicitly blocks 'אימות זהות ב-SMS' and similar strings. "
        "Write 'קוד אימות חד-פעמי' and never sell it as identity verification.",
        "medium",
    ),
    (
        "bulk-send",
        "שליחה קבוצתית לחתימה",
        "/features/bulk-send",
        "שליחה קבוצתית לחתימה",
        "שליחת מסמך לחתימה להרבה אנשים; חתימות בכמות; טופס חתימה לכל העובדים",
        "Bulk/mass send is a paid-tier upsell across the market and a standard enterprise checkbox on "
        "global vendors (DocuSign bulk send, Jotform, signNow).",
        "https://www.docusign.com/products/bulk-send ; https://easy2sign.co.il/",
        "Formy ships bulk send (api/app/Services/BulkSend/) with no plan gate at all. High-value HR and "
        "operations use cases: onboarding packets, annual policy acknowledgements, parent consent forms. "
        "Pair with the contacts address book. NOTE for the writer: describe the sending, not the "
        "channel — WhatsApp/SMS delivery is built but not provisioned in production.",
        "medium",
    ),
    (
        "contacts",
        "פנקס הכתובות",
        "/features/contacts",
        "ניהול אנשי קשר לחתימה",
        "רשימת נמענים; שליחה חוזרת לאותם אנשים; פנקס כתובות טפסים",
        "2SIGN meters contacts explicitly: 50 / 1,000 / 2,500 by tier. Charging for your own address "
        "book is a real friction point worth naming.",
        "https://www.2sign.co.il/pricing/",
        "Formy's contacts are unlimited and ungated on every tier. Small page, easy win, and it feeds "
        "the 2SIGN comparison page directly.",
        "low",
    ),
    (
        "approvals-free",
        "מאשרים ונמענים ב-CC ללא עלות",
        "/features/approval-workflow",
        "תהליך אישור מסמכים",
        "אישור מנהל לפני חתימה; workflow אישורים; מי מאשר מי חותם",
        "No competitor advertises how approval participants are metered — because on most systems every "
        "participant costs a document or an envelope.",
        "https://www.docusign.com/pricing ; https://easy2sign.co.il/",
        "This is a genuine, verifiable, unadvertised cost advantage: "
        + EV_FORMY_META
        + " For an approval-heavy workflow (manager approves, finance CCs, one person signs) Formy "
        "charges 1 while an envelope-based competitor charges for the whole envelope chain. Build the "
        "arithmetic into the page as a worked example.",
        "high",
    ),
    (
        "unlimited-responses",
        "תגובות ללא הגבלה",
        "/features/unlimited-responses",
        "טפסים ללא הגבלת תגובות",
        "כמה תגובות מותר בטופס חינמי; מגבלת תגובות Google Forms; טופס בלי הגבלה",
        "Jotform, Typeform, SurveyMonkey, forms.app and Fillout all meter SUBMISSIONS — that is the "
        "core of their ladder. Israeli signing tools meter documents and cap templates.",
        "https://www.jotform.com/pricing/ ; https://www.typeform.com/pricing/ ; https://www.surveymonkey.com/pricing/",
        "Formy's meter is signatures only; unsigned responses are unlimited on every tier including "
        "Free. This simultaneously attacks the global form builders (whose ladder is submissions) and "
        "the local signing tools (whose ladder is templates). It costs us nothing and is expensive for "
        "either side to match. Should become a recurring proof point across the whole site.",
        "high",
    ),
    (
        "morning-integration",
        "אינטגרציית חשבונית ירוקה / Morning",
        "/features/morning-integration",
        "חשבונית ירוקה אוטומטית מטופס",
        "Morning אינטגרציה; הפקת חשבונית מטופס; חשבונית ירוקה API; חשבונית אחרי תשלום בטופס",
        "No global form builder integrates with Israeli invoicing. Local signing tools do not build "
        "forms. Nobody owns this keyword properly.",
        "https://www.greeninvoice.co.il/ ; https://www.jotform.com/integrations/",
        "Formy integrates with Morning (חשבונית ירוקה) — a uniquely Israeli differentiator that no "
        "international competitor can match and no local signing tool has the form layer for. Target "
        "accountants, bookkeepers and small businesses: the search intent here is commercial and the "
        "audience pays.",
        "high",
    ),
    (
        "ai-form-builder-vs-local",
        "בניית טופס עם AI מול המתחרים הישראליים",
        "/features/ai-form-builder",
        "בניית טופס עם בינה מלאכותית",
        "יצירת טופס אוטומטית; AI form builder עברית; טופס מתיאור בעברית",
        "No Israeli direct rival (Tofsy, easy2sign, 2SIGN, iForms, iSign, PowerDoc) ships AI form "
        "generation. Global builders do (Jotform AI, Typeform, forms.app) but with weak Hebrew.",
        "https://www.jotform.com/ai-form-generator/ ; https://tofsy.co.il/ ; https://iforms.co.il/",
        "The existing /features/ai-form-builder page should be strengthened with the competitive angle: "
        "AI that actually writes correct Hebrew form copy, in RTL, with Israeli field types. Add a "
        "comparison block naming the local vendors that have no AI at all.",
        "medium",
    ),
    (
        "hebrew-rtl-depth",
        "עברית ו-RTL אמיתיים מול תרגום",
        "/features/hebrew-rtl-forms",
        "טפסים בעברית",
        "טופס RTL; Google Forms עברית בעיות; טופס בעברית מותאם מובייל; typeform עברית",
        "Global builders offer interface translation, not RTL-native authoring: known issues with mixed "
        "Hebrew/English strings, number and date fields, PDF export direction, and email templates.",
        "https://www.jotform.com/ ; https://www.typeform.com/ ; https://docs.google.com/forms/",
        "Strengthen the existing page with concrete, demonstrable failure cases from global tools "
        "(screenshot-able), then show Formy's output. This is our foundational differentiator and the "
        "page should be the definitive Hebrew-forms resource, not a feature blurb.",
        "high",
    ),
]

for slug, he_title, target, kw, kw2, comp_evidence, comp_urls, angle, prio in FEATURE_GAPS:
    crow(
        id=f"FEAT-{slug.upper().replace('-', '')}",
        priority=prio,
        cluster="feature-gap-attack",
        intent="commercial",
        title=f"Own the '{he_title}' query against competitor content",
        description=(
            f"Create or substantially rewrite {target} so it is the best Hebrew page on the internet "
            f"for '{kw}'. Requirements: a specific, demonstrable claim in the H1; a worked example or "
            "live proof surface (template, tool, screenshot) rather than adjectives; a comparison block "
            "naming what competitors do differently; FAQPage JSON-LD from visible on-page Q&As; and an "
            "internal link from every related feature page."
        ),
        context=f"{angle}\n\n{EV_CLAIMS}",
        seen_on_competitors=comp_evidence,
        urls=comp_urls,
        target_url=target,
        primary_keyword=kw,
        secondary_keywords=kw2,
        differentiator=(
            "Shipped and verifiable — see docs/competitive/formy-capability-inventory.md for what is "
            "real. Do not invent capability; there is more than enough real product to work with."
        ),
        proof_points=EV_FORMY_EVIDENCE,
        cta=CTA_FEATURE,
        internal_links="/features (index) ; /pricing ; the matching /compare pages ; related /templates",
        success_metric=(
            f"Page-1 for '{kw}' within 90 days; the page becomes a top-10 entry page by organic "
            "sessions; >=2% visit-to-signup."
        ),
        effort="M",
        notes=(
            "Check docs/competitive/formy-capability-inventory.md section 6 — this row exists because "
            "the capability is shipped but neither gated nor marketed."
        ),
    )

# --- C. Pricing / alternative intent ---------------------------------------
PRICING_ROWS = [
    (
        "PRICE-COSTGUIDE",
        "high",
        "כמה עולה חתימה דיגיטלית בישראל — מדריך מחירים",
        "/blog/digital-signature-pricing-israel",
        "כמה עולה חתימה דיגיטלית",
        "מחיר חתימה דיגיטלית; עלות מערכת חתימות; חתימה דיגיטלית מחירון; השוואת מחירים חתימה דיגיטלית",
        "Build the definitive Hebrew price-comparison guide for digital signature in Israel: a "
        "normalized table of every local vendor's real cost per signed document per year, with the "
        "methodology shown. This is the single highest-commercial-intent informational query in the "
        "category and nobody owns it with real numbers.",
        f"Use the normalized table already computed in docs/competitive/pricing-benchmarks.md. "
        f"{EV_TOFSY}\n\n{EV_EASY2SIGN}\n\n{EV_2SIGN}\n\n{EV_ISIGN}\n\n{EV_POWERDOC}\n\n{EV_IFORMS}",
        "https://tofsy.co.il/ ; https://easy2sign.co.il/ ; https://www.2sign.co.il/pricing/ ; "
        "https://iforms.co.il/ ; https://isign.co.il/ ; https://powerdoc.co.il/",
        "Vendors publish price lists; none publishes a normalized cross-vendor comparison, because "
        "normalizing makes the expensive ones look expensive.",
    ),
    (
        "PRICE-HIDDENCOSTS",
        "medium",
        "העלויות הנסתרות במערכות חתימה דיגיטלית",
        "/blog/digital-signature-hidden-costs",
        "עלויות נסתרות חתימה דיגיטלית",
        "מגבלת תבניות; תוספת משתמש; קרדיטים וואטסאפ; מה לא כלול במסלול חתימות",
        "Expose the metering axes buyers do not notice until they are locked in: template caps, contact "
        "caps, per-sub-user fees, separately-sold messaging credits, annual-only billing, and "
        "prices quoted ex-VAT. Then show which of these Formy does not charge for.",
        f"{EV_2SIGN}\n\n{EV_IFORMS}\n\n{EV_POWERDOC}\n\nFormy does not meter contacts or templates-as-"
        f"such, and unsigned responses are unlimited. {EV_FORMY_META}",
        "https://www.2sign.co.il/pricing/ ; https://iforms.co.il/ ; https://powerdoc.co.il/",
        "2SIGN meters contacts (50/1,000/2,500) and templates (1/20/30); iForms' entire ladder is "
        "template count; PowerDoc sells WhatsApp credits separately; 2SIGN and easy2sign quote ex-VAT.",
    ),
    (
        "PRICE-FREECOMPARE",
        "high",
        "מערכת חתימה דיגיטלית בחינם — מה באמת מקבלים",
        "/blog/free-digital-signature-comparison",
        "חתימה דיגיטלית בחינם",
        "מערכת חתימות חינם; טופס חתימה חינם; חתימה דיגיטלית ללא תשלום",
        "High-volume head query with weak, thin results. Build an honest comparison of what every "
        "vendor's free tier actually allows, then convert on Formy's free tier. Must be genuinely "
        "useful to someone who will never pay — that is what makes it rank — while making the upgrade "
        "path obvious to someone who will.",
        "Tofsy Free = 8 signed forms and 3 templates. Formy Free currently = 8 signed submissions "
        "LIFETIME (signed_submissions_window => 'total'), 3 forms, 30 fields. NOTE: "
        "docs/competitive/pricing-proposal-2026-08.md proposes changing Free to a MONTHLY allowance — "
        "check the shipped value in api/config/plans.php on the day you write and do not hard-code it. "
        "CONCEDE THE LOSSES OR THE PAGE WILL NOT BE TRUSTED: IsraeliSign publishes 20 signing "
        "processes per MONTH free, and several rental-contract sites give a contract plus signing away "
        "entirely. A lifetime allowance loses that comparison on volume, so win on what free actually "
        "buys — a real form builder, AI generation, unlimited unsigned responses, signing rounds on "
        "every tier, and the evidence chain. Make the monthly-versus-lifetime distinction explicit for "
        "every vendor; it is the single most useful thing this page can tell a reader.",
        "https://tofsy.co.il/ ; https://www.israelisign.com/he/pricing ; "
        "https://leaselink.co.il/he/pricing ; https://www.ovdim.io/ ; "
        "https://www.jotform.com/pricing/ ; https://www.signwell.com/pricing/",
        "IsraeliSign: 20 signing processes per month, free (last observed 2026-08-14 — re-verify). "
        "Tofsy Free shows 8 without the paid plans' 'בשנה' wording. Ovdim.io: five free documents for "
        "14 days. Easydo: 14-day / 10-signature trial. Formalingo/DevShift: free early-access pilot. "
        "Tofsy Rental and LeaseLink: rental contract plus signing, free. SignWell and several global "
        "vendors run genuinely free low-volume tiers.",
    ),
    (
        "PRICE-ALTERNATIVES-HUB",
        "high",
        "חלופות ישראליות ל-DocuSign — עמוד ריכוז",
        "/compare/docusign-alternatives-israel",
        "חלופה ל-DocuSign בישראל",
        "תחליף לדוקיוסיין; מערכת חתימות ישראלית; DocuSign alternative Israel; חתימה דיגיטלית בשקלים",
        "A roundup hub that ranks for the 'alternative' pattern and funnels to the individual /compare "
        "pages. Cover every credible Israeli option honestly — including rivals — because a roundup "
        "that only praises itself does not rank and does not convert.",
        "Position Formy as the option that is a Hebrew-first form builder AND a signing tool, billed in "
        "shekels, with Israeli invoicing integration. Link out to each /compare page.",
        "https://www.docusign.com/pricing ; https://tofsy.co.il/ ; https://easy2sign.co.il/ ; "
        "https://www.2sign.co.il/ ; https://iforms.co.il/",
        "DocuSign is the category brand; 'alternative to X' is the highest-converting comparison "
        "pattern in B2B SaaS and is currently uncontested in Hebrew.",
    ),
    (
        "PRICE-SWITCHGUIDE",
        "medium",
        "איך עוברים ממערכת חתימות אחרת ל-Formy",
        "/blog/switch-to-formy",
        "מעבר בין מערכות חתימה דיגיטלית",
        "לייצא מסמכים חתומים; להעביר תבניות; לעבור מ-Tofsy; לעבור מ-DocuSign",
        "A practical migration guide: exporting signed documents and templates from each major vendor, "
        "what carries over, what does not, and how to run both systems in parallel during the switch. "
        "Captures buyers at the moment of highest intent — they have already decided to leave.",
        "Cover Tofsy, easy2sign, 2SIGN, iForms, DocuSign. Be specific and practical; a vague migration "
        "page converts nobody. Include a realistic timeline and a checklist the reader can actually use.",
        "https://tofsy.co.il/ ; https://easy2sign.co.il/ ; https://www.2sign.co.il/ ; https://iforms.co.il/",
        "Nobody in the Israeli market publishes migration content; it is unglamorous and high-converting.",
    ),
]

for rid, prio, title, target, kw, kw2, desc, ctx, urls, comp in PRICING_ROWS:
    crow(
        id=rid,
        priority=prio,
        cluster="pricing-and-alternatives",
        intent="commercial-investigation",
        title=title,
        description=desc,
        context=f"{ctx}\n\n{EV_CLAIMS}",
        seen_on_competitors=comp,
        urls=urls,
        target_url=target,
        primary_keyword=kw,
        secondary_keywords=kw2,
        differentiator=(
            "Honest, normalized, sourced numbers with a visible verification date. The category's "
            "content is vendor-serving and unsourced; being trustworthy is the differentiator."
        ),
        proof_points="docs/competitive/pricing-benchmarks.md holds the normalized table and the method.",
        cta=CTA_COMPARE,
        internal_links="/pricing ; /compare (index) ; /features/digital-signature",
        success_metric=f"Page-1 for '{kw}' in 90 days; >=3% CTR; >=2% visit-to-signup.",
        effort="L",
        notes=(
            "Re-verify every competitor price on their live page before publishing and stamp the page "
            "with the verification date. Prices in this row decay fast."
        ),
    )

# --- D. Category / roundup and trust content -------------------------------
CATEGORY_ROWS = [
    (
        "CAT-BESTSIGN",
        "high",
        "מערכות חתימה דיגיטלית בישראל — מדריך השוואה מלא",
        "/blog/digital-signature-software-israel",
        "מערכת חתימה דיגיטלית",
        "תוכנת חתימה דיגיטלית; השוואת מערכות חתימה; מערכת חתימות לעסק; חתימה דיגיטלית לעסקים",
        "The category head term. Build an exhaustive, genuinely neutral roundup of every Israeli option "
        "with a scoring rubric stated up front (form building, signing depth, evidence, limits, price, "
        "Hebrew support, integrations). Include vendors that beat us on specific axes — the page's "
        "authority comes from being complete, and the conversion comes from the reader recognising "
        "their own requirements in the rubric.",
        "Cover Tofsy, easy2sign, 2SIGN, iForms, iSign, PowerDoc, EasyDo, Comsign, plus DocuSign and "
        "Adobe Sign as the international options. Use docs/competitive/landscape-israel.md as the "
        "source of record.",
    ),
    (
        "CAT-FORMBUILDERS",
        "medium",
        "מערכות בניית טפסים בעברית — השוואה",
        "/blog/hebrew-form-builders-comparison",
        "מערכת לבניית טפסים",
        "בניית טפסים אונליין; תוכנה ליצירת טפסים; טופס דיגיטלי לעסק; חלופה ל-Google Forms",
        "The form-builder half of the category, where the competitors are Google Forms, Jotform, "
        "Typeform, Microsoft Forms, Wix and Tally. Rubric must include RTL quality, PDF export "
        "direction, Hebrew email templates and Israeli integrations — the axes where global tools "
        "actually fail and where generic English roundups never look.",
        "We already have 8 /compare pages for these vendors; this roundup should be the hub that links "
        "them all and consolidates the cluster.",
    ),
    (
        "CAT-LEGALGUIDE",
        "high",
        "חתימה אלקטרונית בישראל — המדריך המשפטי",
        "/blog/electronic-signature-law-israel",
        "חוק חתימה אלקטרונית",
        "תוקף משפטי חתימה דיגיטלית; חתימה אלקטרונית מאושרת; חתימה מאובטחת; האם חתימה דיגיטלית קבילה",
        "The trust query that gates every purchase in this category. Explain the three tiers of "
        "חוק חתימה אלקטרונית תשס\"א-2001 accurately, what each requires, and which business documents "
        "actually need which tier. This page must be scrupulously accurate — it is the page a lawyer "
        "will read.",
        "READ docs/competitive/positioning-and-claims.md AND docs/signing-legal-signoff.md BEFORE "
        "WRITING. Published copy currently claims only the ordinary tier. Do not claim מאובטחת or "
        "מאושרת for Formy. Say plainly that a certified signature requires a licensed גורם מאשר and "
        "that Formy does not issue one. Note that the 2024 amendment could not be retrieved from "
        "primary sources — do not assert its contents. Being the honest page here beats every "
        "competitor page that blurs the tiers, and it is the only version that survives legal review.",
    ),
    (
        "CAT-TEMPLATES",
        "medium",
        "תבניות מסמכים לחתימה — ספרייה מול המתחרים",
        "/templates",
        "תבניות טפסים לחתימה",
        "חוזה שכירות לחתימה; טופס הצטרפות עובד; הסכם סודיות NDA; טופס הסכמה מדעת",
        "Competitors gate template COUNT (Tofsy 3/5/25/50, 2SIGN 1/20/30, iForms prices per template). "
        "Audit our template library against theirs, fill the gaps, and make the library a ranking asset "
        "with one indexable page per template and real Hebrew legal-adjacent copy.",
        "Formy caps forms, not templates, and the proposal in "
        "docs/competitive/pricing-proposal-2026-08.md removes form caps on paid tiers entirely. If that "
        "ships, 'unlimited forms and templates' becomes a headline claim across the library.",
    ),
    (
        "CAT-INDUSTRY",
        "medium",
        "עמודי פתרון לפי ענף מול תוכן המתחרים",
        "/solutions",
        "טפסים לענף",
        "טפסים לנדל\"ן; טפסים לקליניקה; טפסים לרואי חשבון; טפסים לעמותות; טפסים לבתי ספר",
        "Audit competitor industry/solution pages and build a better page for each vertical where they "
        "have coverage and we do not. Each page needs the actual documents that vertical signs, a real "
        "template, and the compliance angle that vertical cares about.",
        "easy2sign, iForms and EasyDo all publish vertical pages. Our /solutions/[slug] infrastructure "
        "already exists in client/data/seo/solution-pages.js — this is a content gap, not a build.",
    ),
]

for rid, prio, title, target, kw, kw2, desc, ctx in CATEGORY_ROWS:
    crow(
        id=rid,
        priority=prio,
        cluster="category-roundup",
        intent="informational-commercial",
        title=title,
        description=desc,
        context=f"{ctx}\n\n{EV_CLAIMS}",
        seen_on_competitors=(
            "Category roundups in this market are vendor-owned and unsourced. A neutral, complete, "
            "dated roundup with a stated rubric outranks them on quality signals alone."
        ),
        urls="https://tofsy.co.il/ ; https://easy2sign.co.il/ ; https://www.2sign.co.il/ ; "
        "https://iforms.co.il/ ; https://isign.co.il/ ; https://powerdoc.co.il/ ; https://easydo.co.il/",
        target_url=target,
        primary_keyword=kw,
        secondary_keywords=kw2,
        differentiator="Completeness, a stated scoring rubric, sourced numbers, and a visible verification date.",
        proof_points="docs/competitive/landscape-israel.md is the source of record for the vendor list.",
        cta=CTA_COMPARE,
        internal_links="/compare (index) ; /features (index) ; /pricing ; /templates",
        success_metric=f"Page-1 for '{kw}' in 120 days; becomes a top-5 organic entry page.",
        effort="L",
        notes="Neutrality is the ranking strategy here. A roundup that only praises Formy will not rank.",
    )


# --- E. Late-verified competitors and niches (added 2026-08-14) ------------
# Sourced from the government/institutional research pass. Every price here is
# "last observed" and MUST be re-verified on the live page before publication.

crow(
    id="CMP-WIXFORMS",
    priority="high",
    cluster="head-to-head",
    intent="commercial",
    title="Formy מול Wix Forms — טפסים בעברית עם חתימה",
    description=(
        "Wix has the largest small-business distribution in Israel, and its newer Wix Forms product "
        "still carries an OPEN right-to-left support request on Wix's own support site. That is a "
        "first-party, citable admission of the exact gap Formy exists to fill. Build the page around "
        "it: an RTL-native builder, Hebrew PDF output that reads correctly, Hebrew signer emails, and "
        "a signature flow that is not gated behind a website plan. Target Wix site owners who need a "
        "real Hebrew form, not a replacement website."
    ),
    context=(
        "This is the highest-distribution comparison on the board and the easiest to argue honestly, "
        "because we are not claiming Wix is bad — we are citing their own open feature request. Do "
        "not attack Wix as a website builder; the reader probably likes their Wix site and should "
        "keep it. Position Formy as the form layer that embeds into it.\n\n"
        + EV_CLAIMS
    ),
    seen_on_competitors=(
        "Wix Forms signature field requires a qualifying paid Wix plan, and Wix's own documentation "
        "warns that legal effect depends on jurisdiction. Elementor Pro Forms supports RTL but has no "
        "native signature field at all, so WordPress users bolt on third-party plugins."
    ),
    urls=(
        "https://support.wix.com/he/article/בקשת-פיתוח-ב-wix-forms-תמיכת-rtl-ימין-לשמאל-בעברית ; "
        "https://support.wix.com/he/article/wix-forms-הוספת-שדה-חתימה ; "
        "https://elementor.com/help/form-widget/"
    ),
    target_url="/compare/wix-forms-alternative",
    primary_keyword="חלופה ל-Wix Forms",
    secondary_keywords="טפסים בעברית לאתר Wix; שדה חתימה Wix; טופס עם חתימה דיגיטלית לאתר; הטמעת טופס באתר",
    differentiator=(
        "RTL-native by design versus an open RTL request; signing on every tier including Free; "
        "Hebrew PDF and Hebrew signer notifications; embeds into the existing Wix site."
    ),
    proof_points=EV_FORMY_EVIDENCE,
    cta=CTA_COMPARE,
    internal_links="/features/hebrew-rtl ; /features/embed ; /pricing ; /templates",
    success_metric="Page-1 for 'חלופה ל-Wix Forms' in 120 days; measurable assisted signups from Wix-referred sessions.",
    effort="M",
    notes=(
        "Cite the Wix RTL request by URL and quote it accurately. Re-check whether it has been closed "
        "before publishing — if Wix ships RTL, the page needs a different angle and the claim must go."
    ),
)

crow(
    id="CMP-SIGNFLOW",
    priority="medium",
    cluster="head-to-head",
    intent="commercial",
    title="Formy מול SignFlow",
    description=(
        "SignFlow is the closest local rival by product shape: Hebrew/RTL signing, templates, audit "
        "trail, webhooks and Zapier. Notably their terms state plainly that the signature they produce "
        "is an ordinary electronic signature — the same honest position Formy takes. So this page "
        "cannot be won on legal claims. Win it on the form builder (they start from a document, we "
        "start from a form), AI generation, unlimited unsigned responses, approvals and CC not "
        "consuming quota, and the Morning integration."
    ),
    context=(
        "Treat SignFlow's honesty as a compliment, not an attack surface — a page that mocks a "
        "competitor for being accurate about the law reads badly and invites the same scrutiny on us. "
        "Re-verify their current plan structure and credit model before writing; it was credit-based "
        "when last observed.\n\n" + EV_CLAIMS
    ),
    seen_on_competitors=(
        "SignFlow (signflow.co.il): Hebrew/RTL signing, reusable templates, audit trail, webhooks, "
        "Zapier integration, credit-based pricing. Their terms describe the signature as ordinary."
    ),
    urls="https://signflow.co.il/",
    target_url="/compare/signflow-alternative",
    primary_keyword="חלופה ל-SignFlow",
    secondary_keywords="SignFlow מחיר; השוואת מערכות חתימה בעברית; מערכת חתימה עם בניית טפסים",
    differentiator=(
        "Form builder plus signing in one product, AI form generation, unlimited unsigned responses, "
        "and approvals/CC recipients that do not consume signature quota."
    ),
    proof_points=EV_FORMY_META + "\n\n" + EV_FORMY_EVIDENCE,
    cta=CTA_COMPARE,
    internal_links="/features/signature ; /features/ai-form-builder ; /pricing",
    success_metric="Page-1 for 'חלופה ל-SignFlow' in 150 days.",
    effort="M",
    notes="Lower priority than Tofsy/easy2sign — smaller search volume, but a well-matched product and a likely rising rival.",
)

crow(
    id="CMP-RENTAL",
    priority="high",
    cluster="vertical-attack",
    intent="commercial",
    title="חוזה שכירות דיגיטלי לחתימה — אשכול תוכן ייעודי",
    description=(
        "The rental-contract niche is a self-contained SEO battleground with its own dedicated "
        "competitors, high seasonal volume and strong commercial intent from landlords, property "
        "managers and agencies. Build a cluster, not a page: the contract itself as a ready template, "
        "a guide to signing it remotely, the evidence question ('what do I show if the tenant denies "
        "signing?'), and a comparison of the free contract sites. Target the repeat sender — an agency "
        "or a landlord with several units — not the one-time tenant."
    ),
    context=(
        "This is where the Section 3A burden-of-proof argument is at its most persuasive and most "
        "concrete: under the Electronic Signature Law the side that controlled the signing method "
        "generally has to prove the other side signed, so a landlord who sends contracts is exactly "
        "the person who needs a verifiable evidence trail. Read docs/competitive/positioning-and-claims.md "
        "before writing that section and keep it factual — describe the burden and describe our "
        "evidence, do not assert a legal tier or a litigation outcome.\n\n" + EV_CLAIMS
    ),
    seen_on_competitors=(
        "Tofsy Rental: rental contract and signing, free. LeaseLink: base contract and signing free, "
        "ILS 79 one-off bundle. HozeAI: ILS 59 per contract. Hozly: SMS identity, PAdES-B-T and "
        "SHA-256 audit evidence — technically the most sophisticated local rival found, and still "
        "explicitly an ordinary-tier signature. Also hoze.org.il, DocuChik, Chik, Kovetz. "
        "(All last observed 2026-08-14 — re-verify.)"
    ),
    urls=(
        "https://tofsy.co.il/טפסים/חוזה-שכירות/ ; https://leaselink.co.il/he/pricing ; "
        "https://hozeai.mazekal.co.il/ ; https://www.hozly.co/contracts/rental-agreement"
    ),
    target_url="/templates/rental-agreement + /blog/rental-contract-digital-signature",
    primary_keyword="חוזה שכירות לחתימה דיגיטלית",
    secondary_keywords="חוזה שכירות אונליין; חתימה על חוזה שכירות מרחוק; חוזה שכירות דירה להורדה; חוזה שכירות דיגיטלי",
    differentiator=(
        "The incumbents give away one contract; Formy gives a landlord or agency a reusable, editable "
        "form that produces a signed PDF plus a verifiable evidence chain, every time, at scale."
    ),
    proof_points=EV_FORMY_EVIDENCE,
    cta=CTA_FEATURE,
    internal_links="/templates ; /features/signature-evidence ; /solutions/real-estate-forms ; /pricing",
    success_metric=(
        "Page-1 for 'חוזה שכירות לחתימה דיגיטלית' in 150 days; the cluster produces qualified signups "
        "from repeat senders, measured by second-document rate rather than raw signups."
    ),
    effort="L",
    notes=(
        "Competing against free requires a different offer, not a better price. The free sites win the "
        "one-off tenant; we should not try to. Aim every page at the person who will send a contract "
        "again next month."
    ),
)

crow(
    id="FEAT-BURDENOFPROOF",
    priority="high",
    cluster="feature-attack",
    intent="informational-commercial",
    title="מי צריך להוכיח שהלקוח חתם? — נטל ההוכחה בחתימה אלקטרונית",
    description=(
        "The most under-served high-intent question in the category, and the strongest honest argument "
        "Formy has. Under the Electronic Signature Law, the party that designed or controlled the "
        "signing method generally bears the burden of proving the other side signed — meaning the "
        "business sending the document carries the risk, not the signer. Almost no competitor page "
        "explains this, because most of them would rather imply their signature is legally bulletproof. "
        "Explain it plainly, then show precisely what evidence Formy produces and how a reader verifies "
        "it independently."
    ),
    context=(
        "MANDATORY READING before writing: docs/competitive/positioning-and-claims.md and "
        "docs/competitive/landscape-gov-institutional.md §1. The rules for this page are strict, and "
        "they are also what makes it rank: describe the burden of proof accurately, describe our "
        "evidence chain accurately, and connect the two without asserting a legal tier, a presumption, "
        "or a courtroom outcome. State that OTP, TLS, SHA-256 and audit trails strengthen evidence "
        "without themselves establishing statutory secure status — saying so is what distinguishes this "
        "page from every vendor page that overclaims. This page will be read by lawyers.\n\n" + EV_CLAIMS
    ),
    seen_on_competitors=(
        "Israeli vendor pages overwhelmingly blur the three legal tiers and assert admissibility "
        "without qualification. Hozly is a notable exception, stating its ordinary tier explicitly. No "
        "competitor page found builds its argument on the burden-of-proof allocation, which is the "
        "provision that actually determines who carries the risk."
    ),
    urls=(
        "https://www.nevo.co.il/law_html/law00/72042.htm ; "
        "https://main.knesset.gov.il/apps/legislation/main/bills/2064242 ; "
        "https://www.gov.il/he/pages/approving_authorities"
    ),
    target_url="/blog/burden-of-proof-electronic-signature",
    primary_keyword="נטל ההוכחה חתימה אלקטרונית",
    secondary_keywords="איך מוכיחים שלקוח חתם; האם חתימה דיגיטלית קבילה בבית משפט; ראיות לחתימה אלקטרונית; לקוח מכחיש שחתם",
    differentiator=(
        "A hash-chained, tamper-evident record with per-signer intent-to-sign consent and an "
        "independently checkable verification page — aimed at exactly the party the law puts the "
        "burden on."
    ),
    proof_points=EV_FORMY_EVIDENCE,
    cta=CTA_FEATURE,
    internal_links="/features/signature-evidence ; /blog/electronic-signature-law-israel ; /pricing",
    success_metric=(
        "Page-1 for 'נטל ההוכחה חתימה אלקטרונית' and top-3 for 'לקוח מכחיש שחתם' in 150 days; high "
        "scroll depth and above-average signup rate, since this is a decision-stage reader."
    ),
    effort="M",
    notes=(
        "Have this one reviewed before publishing. It is the highest-value page on the board and also "
        "the one where an overstated sentence does the most damage."
    ),
)


# --------------------------------------------------------------------------
# BOARD 2 — general high-intent organic growth
# --------------------------------------------------------------------------

GENERAL_ROWS = []


def grow(**kw):
    row = {f: "" for f in FIELDS}
    row["status"] = "todo"
    row.update(kw)
    GENERAL_ROWS.append(row)


QUALIFIER = (
    "AUDIENCE QUALITY GATE: this row must attract someone who can sign up and pay. Write for a business "
    "buyer — a business owner, office manager, HR lead, accountant, clinic manager or agency. Reject "
    "any angle whose likely searcher is a student, a job seeker, a one-off consumer looking for a free "
    "PDF trick, or someone searching for a government form to submit to the government. If the query "
    "cannot plausibly end in a paid Formy workspace, do not build the page — flag the row as "
    "'rejected-low-intent' in status and say why in notes."
)

VERTICALS = [
    (
        "realestate",
        "נדל\"ן ותיווך",
        "/solutions/real-estate-forms",
        "טפסים לנדל\"ן",
        "חוזה שכירות דיגיטלי; טופס בלעדיות לחתימה; הסכם תיווך אונליין; נספח הארכת שכירות",
        "Estate agents and property managers sign a high volume of standard documents with remote "
        "parties, repeatedly, from templates. Highest document-volume vertical per employee in the "
        "Israeli SMB market, and the documents are the same every time — the exact shape our meter and "
        "our template library reward.",
        "Rental agreements, exclusivity agreements, brokerage agreements, lease extension appendices, "
        "condition reports. Note: client/data/seo/rental-extension-appendix.js already exists — check "
        "what is built before writing.",
        "high",
    ),
    (
        "clinics",
        "קליניקות ומטפלים",
        "/solutions/clinic-forms",
        "טפסים לקליניקה",
        "טופס הסכמה מדעת; טופס אנמנזה דיגיטלי; טופס קבלת מטופל; הצהרת בריאות אונליין",
        "Private clinics, therapists, dentists and aesthetic practices need signed informed-consent and "
        "intake forms from every new patient, on a phone, in Hebrew. Recurring volume, clear compliance "
        "motivation, and they pay for tools.",
        "Informed consent, intake/anamnesis, health declarations, cancellation policies, minor consent. "
        "Privacy framing matters — link /features/privacy-compliance. Do NOT make medical or "
        "regulatory-compliance guarantees.",
        "high",
    ),
    (
        "accountants",
        "רואי חשבון ויועצי מס",
        "/solutions/accountant-forms",
        "טפסים לרואה חשבון",
        "טופס ייפוי כוח לרואה חשבון; טופס פתיחת תיק לקוח; הסכם שכר טרחה; טופס הרשאה לחיוב חשבון",
        "Accountants onboard clients with signed engagement letters and powers of attorney, and they "
        "are the single best vertical for the Morning/חשבונית ירוקה integration story. They also "
        "recommend tools to their own clients — high referral leverage.",
        "Engagement letters, power of attorney, client onboarding packets, fee agreements. This vertical "
        "should carry the Morning integration prominently.",
        "high",
    ),
    (
        "hr",
        "משאבי אנוש וקליטת עובדים",
        "/solutions/hr-onboarding-forms",
        "טפסי קליטת עובד",
        "טופסי קליטת עובד; תיק עובד דיגיטלי; הסכם עבודה לחתימה; טופס סיום העסקה",
        "HR signs a packet per hire and an acknowledgement per policy per employee per year — the "
        "clearest recurring-volume case in the market, and the natural home for bulk send.",
        "Employment agreements, confidentiality undertakings, equipment handover, policy "
        "acknowledgements. Pair with /features/bulk-send and the contacts address book. "
        "HARD CONSTRAINT — FORM 101: Formy is NOT on the Tax Authority's approved list of electronic "
        "Form 101 systems (Jan-2026 procedure, 30 systems; iForms and Easydo are on it, we are not), "
        "and the employer's locked final 101 PDF requires a certified signature Formy does not produce. "
        "You may write EDUCATIONAL content about form 101 that links to the official gov.il process, "
        "and you may target the rest of the onboarding packet. You may NOT state or imply that Formy "
        "replaces, digitises or serves as the employer's annual 101 system, and 'טופס 101' must not be "
        "a conversion target. See docs/competitive/landscape-gov-institutional.md §0.",
        "high",
    ),
    (
        "nonprofits",
        "עמותות ומלכ\"רים",
        "/solutions/nonprofit-forms",
        "טפסים לעמותה",
        "טופס הרשמה למתנדבים; טופס תרומה; אישור השתתפות בפעילות; טופס הסכמת הורים",
        "Nonprofits collect volunteer registrations, parental consents and donation forms at scale, "
        "usually with no budget for DocuSign and no technical staff. Good fit for the free and entry "
        "tiers, with real expansion as they grow.",
        "Volunteer registration, parental consent, donation and standing-order forms, activity waivers. "
        "Be careful: the audience is real but price-sensitive — target the organisation, not the "
        "individual volunteer.",
        "medium",
    ),
    (
        "education",
        "בתי ספר, גנים וחוגים",
        "/solutions/education-forms",
        "טפסים לבית ספר",
        "טופס הסכמת הורים לטיול; טופס רישום לחוג; הצהרת בריאות תלמיד; טופס אישור צילום",
        "Schools, kindergartens and after-school programmes send the same consent forms to every parent "
        "every term. Extremely high volume, strongly seasonal (see docs/seo/seasonal-seo-calendar.md), "
        "and the buyer is the administrator, not the parent.",
        "Trip consent, activity registration, health declarations, photography consent. Target the "
        "ADMINISTRATOR. A parent searching for a form to fill in is junk traffic for us — frame every "
        "title and meta description around creating and sending, never around filling in.",
        "medium",
    ),
    (
        "agencies",
        "סוכנויות ופרילנסרים",
        "/solutions/agency-forms",
        "טפסים לסוכנות",
        "הסכם התקשרות ללקוח; טופס בריף לקוח; הצעת מחיר לחתימה; NDA דיגיטלי",
        "Agencies and freelancers sign a proposal and an NDA per client and want it to look "
        "professional and branded. Strong fit for remove_branding and custom domain — a genuine "
        "upgrade driver rather than a volume driver.",
        "Client agreements, NDAs, quotes/proposals for signature, project briefs. Pair with "
        "/features/white-label and /features/custom-domain.",
        "medium",
    ),
    (
        "trades",
        "בעלי מקצוע ושירות שטח",
        "/solutions/field-service-forms",
        "טפסים לבעלי מקצוע",
        "טופס אישור עבודה בשטח; הצעת מחיר לחתימה בנייד; טופס מסירה ללקוח; דוח שירות חתום",
        "Contractors, installers and technicians need a customer signature on a phone, on site, often "
        "with a photo attached. Mobile-first RTL signing is the whole product for them.",
        "Work authorisation, on-site quotes, delivery/handover confirmations, service reports. Lead with "
        "mobile and file upload; link /features/file-upload and /features/save-and-resume.",
        "medium",
    ),
]

for slug, he_name, target, kw, kw2, why, docs, prio in VERTICALS:
    grow(
        id=f"VERT-{slug.upper()}",
        priority=prio,
        cluster="vertical-solutions",
        intent="commercial",
        title=f"Build the {he_name} solution page and template set",
        description=(
            f"Create {target} as a full solution page for {he_name}, plus at least three real, "
            "downloadable/usable Hebrew templates for the documents listed in context. The page must "
            "answer: which documents this business signs, how Formy handles each, what it costs, and "
            "how to start in under five minutes. Include a worked example with real numbers, and an "
            "FAQ block that feeds FAQPage JSON-LD from visible on-page content."
        ),
        context=f"WHY THIS VERTICAL: {why}\n\nDOCUMENTS TO COVER: {docs}\n\n{QUALIFIER}\n\n{EV_CLAIMS}",
        seen_on_competitors=(
            "easy2sign, iForms and EasyDo publish vertical pages; they are thin and template-free. A "
            "page that ships the actual templates outranks a page that describes them."
        ),
        urls="https://easy2sign.co.il/ ; https://iforms.co.il/ ; https://easydo.co.il/",
        target_url=target,
        primary_keyword=kw,
        secondary_keywords=kw2,
        differentiator=(
            "Hebrew-first RTL forms, signing rounds on every tier, evidence chain, mobile signing, and "
            "Israeli integrations — sold against the specific documents this vertical actually signs."
        ),
        proof_points="Ship real templates. A vertical page without templates is a brochure.",
        cta=(
            f"Primary CTA: 'להתחיל עם תבנית מוכנה' to /register?ref=solution_{slug} carrying the "
            "template. Secondary: /pricing. Every template page CTAs back to this hub."
        ),
        internal_links=f"/solutions (index) ; /templates ; /pricing ; /features/digital-signature ; {target}",
        success_metric=(
            f"Page-1 for '{kw}' in 120 days; >=2.5% visit-to-signup from the page; at least one "
            "template page in the top 10 entry pages."
        ),
        effort="L",
        notes=(
            "client/data/seo/solution-pages.js drives the route and sitemap — add the slug there. "
            "Check client/data/templates/content/ (one <slug>.json per template) for templates that already exist."
        ),
    )

GENERAL_TASKS = [
    (
        "GEN-INTENTAUDIT",
        "high",
        "technical-seo",
        "informational",
        "Audit the blog for low-intent traffic and re-point or prune it",
        "Pull the last 90 days of GSC data and classify every blog URL by whether its searcher can "
        "plausibly become a paying customer. Separate three buckets: (a) commercial intent — keep and "
        "strengthen the CTA; (b) top-of-funnel but adjacent — keep, add a genuine next step; (c) junk "
        "— someone looking for a government form to submit, a student, or a free-PDF-trick searcher. "
        "For bucket (c) produce a keep/merge/redirect/noindex recommendation per URL. Do not delete "
        "anything in this row; produce the mapping and open it for review.",
        "docs/seo/seo-master-board-2026-07-30.csv row 1 already found the signature cluster carries "
        "22,796 impressions against 25 clicks over 90 days at average position 36.3 — that is the "
        "shape of a page pulling the wrong audience or losing to better results. This row generalises "
        "that analysis across the blog. Junk traffic is not neutral: it depresses sitewide engagement "
        "signals and wastes the crawl budget that the commercial pages need.",
        "/blog (audit, no single target URL)",
        "n/a — audit row",
        "S",
    ),
    (
        "GEN-CTAFRAME",
        "high",
        "conversion",
        "commercial",
        "Reframe every high-impression page from 'fill in a form' to 'create and send a form'",
        "Rewrite the H1, meta title, meta description and primary CTA on the 20 highest-impression "
        "pages so the promise is aimed at the person who CREATES and SENDS the document, not the "
        "person who fills it in. A page titled 'טופס הסכמת הורים' attracts parents; a page titled "
        "'יצירת טופס הסכמת הורים ושליחתו לחתימה' attracts the administrator who pays. Keep the "
        "existing URL and the topical relevance — change the framing, not the subject.",
        "This is the single highest-leverage lever for audience quality. The same keyword can serve two "
        "populations with opposite commercial value, and the title tag decides which one clicks. "
        "Measure before/after by visit-to-signup rate per page, not by sessions — sessions will "
        "legitimately fall.",
        "top 20 pages by impressions",
        "n/a — applies across pages",
        "M",
    ),
    (
        "GEN-SCHEMA",
        "medium",
        "technical-seo",
        "informational",
        "Extend structured data across features, solutions and comparison pages",
        "Add SoftwareApplication + Offer JSON-LD to /features pages, FAQPage to every page with visible "
        "Q&As, BreadcrumbList sitewide, and HowTo where a page genuinely documents steps. The pricing "
        "page already builds its offers from usePricingTiers() so structured data cannot advertise a "
        "price the page does not show — reuse that pattern everywhere rather than hand-writing JSON-LD.",
        "Structured data is how AI Overviews, ChatGPT and Perplexity cite a source. Per Google's "
        "policy, FAQPage answers MUST be visible on the page — client/pages/index.vue already does this "
        "correctly with a details/summary accordion. Follow that precedent; do not add hidden JSON-LD.",
        "sitewide",
        "n/a — technical",
        "M",
    ),
    (
        "GEN-INTERNALLINK",
        "high",
        "technical-seo",
        "commercial",
        "Build a deliberate internal linking graph from informational to commercial pages",
        "Map every blog post to the one feature, solution or comparison page that is its commercial "
        "destination, and add a contextual in-body link (not a footer link) within the first two "
        "screens. Then add reciprocal 'related' modules on the commercial pages. Produce the mapping as "
        "a reviewable table before making changes.",
        "Formy has a large Hebrew blog estate whose authority currently does not flow anywhere "
        "commercial. This is free ranking power for the pages that convert, and it is the cheapest "
        "high-impact SEO work available on a site this size.",
        "sitewide",
        "n/a — technical",
        "M",
    ),
    (
        "GEN-CTRPASS",
        "medium",
        "conversion",
        "commercial",
        "Run a title and meta-description CTR pass on high-impression, low-click pages",
        "Identify every page above 500 impressions with CTR below 1%, and rewrite the title and meta "
        "description to state a specific outcome and a number rather than a topic. Hebrew titles must "
        "read naturally in RTL and must not exceed the pixel width that truncates in Hebrew SERPs. "
        "Re-measure after 30 days and keep a decision log entry per page.",
        "docs/seo/blog-meta-ctr-checklist.md and docs/seo/ctr-priorities-gsc-2026-07-02.csv already "
        "exist — read both before starting so this row extends the prior work instead of repeating it. "
        "Log outcomes in docs/seo/decision-log/.",
        "high-impression low-CTR pages",
        "n/a — applies across pages",
        "S",
    ),
    (
        "GEN-TOOLSFUNNEL",
        "medium",
        "product-led",
        "transactional",
        "Convert the free /tools pages into a qualified signup funnel",
        "Audit every page under /tools. For each, add a contextual next step that only makes sense for "
        "a business user — e.g. from the signature verification tool, 'send your next document with a "
        "verifiable evidence chain'. Track tool-to-signup conversion per tool and retire or noindex any "
        "tool that produces traffic but no qualified signups.",
        "Free tools attract volume but often the wrong volume. The test is not sessions, it is signups "
        "per session. /tools/signature-verification is the strongest one because using it means the "
        "reader already cares about signed-document integrity — exactly our buyer.",
        "/tools/*",
        "n/a — applies across tools",
        "M",
    ),
    (
        "GEN-SEASONAL",
        "medium",
        "content-calendar",
        "commercial",
        "Ship the seasonal content calendar ahead of each Israeli demand peak",
        "Publish and refresh seasonal content 6-8 weeks before each peak: school registration and "
        "consent forms before the academic year, employment onboarding content before the tax year, "
        "event and RSVP content before the holidays, rental agreements around common lease-renewal "
        "dates. Each piece must target the organiser, not the participant.",
        "docs/seo/seasonal-seo-calendar.md already exists — this row operationalises it. Seasonal pages "
        "must be published early enough to be indexed and to accumulate signals before the peak; "
        "publishing during the peak is publishing too late. Tax-season content: read the Form 101 "
        "constraint in the VERT-HR row and in docs/competitive/landscape-gov-institutional.md §0 before "
        "writing anything that mentions 101.",
        "/blog seasonal cluster",
        "n/a — recurring",
        "M",
    ),
    (
        "GEN-FRESHNESS",
        "medium",
        "content-maintenance",
        "informational",
        "Run the freshness cycle on decaying commercial pages",
        "Identify pages whose average position has declined over two consecutive months, refresh the "
        "substance (not just the date), re-verify every factual claim and price, and re-submit. Any "
        "page carrying competitor pricing must be re-verified against the competitor's live page and "
        "re-stamped with a new verification date.",
        "docs/seo/content-freshness-cadence.md defines the cadence. Competitor prices in the comparison "
        "cluster decay fastest and are the most damaging when stale, because a wrong competitor price "
        "is the fastest way to lose credibility with a buyer who is looking at both tabs.",
        "decaying pages",
        "n/a — recurring",
        "S",
    ),
    (
        "GEN-BACKLINKS",
        "medium",
        "off-page",
        "authority",
        "Earn links from Israeli business, accounting and legal publications",
        "Pitch genuinely original, data-backed pieces to Israeli business media, accounting and "
        "bookkeeping communities, HR communities and legal-tech newsletters. The normalized "
        "digital-signature pricing analysis and the electronic-signature-law explainer are the two "
        "assets most likely to earn editorial links, because both are things nobody else has published.",
        "docs/seo/backlink-digital-pr-plan.md and docs/seo/backlinks/ already exist — extend them. "
        "Israeli-domain links matter disproportionately for Hebrew ranking. Do not buy links.",
        "off-page",
        "n/a — off-page",
        "L",
    ),
    (
        "GEN-AISEARCH",
        "high",
        "ai-visibility",
        "informational-commercial",
        "Make Formy the cited source in Hebrew AI answers about forms and signing",
        "Optimise for citation by AI Overviews, ChatGPT, Perplexity and Gemini: give every key page a "
        "crisp, quotable, self-contained definitional paragraph near the top; keep entity naming "
        "consistent in both scripts ('Formy (פורמי)'); publish sourced, dated, original data that an AI "
        "answer needs a citation for; and maintain the FAQPage coverage. Then measure — track brand "
        "mentions and citations in AI answers for the 30 head queries monthly.",
        "AI search is where high-intent Hebrew B2B research increasingly starts, and it rewards exactly "
        "what this board is already producing: original normalized data, explicit entity definitions "
        "and honest comparisons. client/pages/index.vue already carries the 'מה זה Formy (פורמי)' "
        "definitional FAQ answer for this reason — extend the pattern to the category head terms.",
        "sitewide",
        "n/a — strategic",
        "M",
    ),
    (
        "GEN-LANDINGSPEED",
        "medium",
        "technical-seo",
        "n/a",
        "Protect Core Web Vitals on the commercial pages",
        "Measure LCP, INP and CLS on /pricing, /features/*, /compare/* and /solutions/* on a real "
        "Israeli mobile connection, and fix regressions. Hebrew webfont loading is the usual LCP "
        "culprit — verify the font strategy specifically rather than assuming the generic advice "
        "applies.",
        "The commercial pages are where a ranking loss costs revenue. Existing pages already claim "
        "sub-second mobile loading in the landing FAQ (client/composables/useLandingContent.js) — that "
        "claim needs to stay true, which makes this a claims-accuracy row as well as a performance row.",
        "commercial pages",
        "n/a — technical",
        "M",
    ),
    (
        "GEN-TEMPLATESEO",
        "high",
        "templates",
        "transactional",
        "Give every template its own indexable, conversion-shaped page",
        "Ensure each template in the library has a dedicated indexable URL with unique Hebrew copy "
        "explaining when the document is used, what it must contain, and how to send it for signature — "
        "then a direct 'use this template' CTA into the product. Templates are transactional-intent "
        "entry points and should be treated as landing pages, not catalogue entries.",
        "Competitors meter template COUNT (Tofsy 3/5/25/50, 2SIGN 1/20/30, iForms prices per template), "
        "so a large, free, well-documented public template library is both an SEO asset and a direct "
        "competitive attack. client/data/templates/content/<slug>.json already holds each template's content — "
        "check what exists before writing new ones.",
        "/templates/*",
        "תבנית טופס",
        "L",
    ),
]

for rid, prio, cluster, intent, title, desc, ctx, target, kw, effort in GENERAL_TASKS:
    grow(
        id=rid,
        priority=prio,
        cluster=cluster,
        intent=intent,
        title=title,
        description=desc,
        context=f"{ctx}\n\n{QUALIFIER}\n\n{EV_CLAIMS}",
        seen_on_competitors="n/a — this row is about Formy's own estate, not a competitor gap.",
        urls=(
            "https://search.google.com/search-console ; "
            "https://developers.google.com/search/docs/appearance/structured-data/search-gallery ; "
            "https://web.dev/vitals/"
        ),
        target_url=target,
        primary_keyword=kw,
        secondary_keywords="n/a — this row is a programme of work, not a single-keyword page.",
        differentiator=(
            "Audience quality over raw volume: the goal is qualified signups, not sessions. Sessions "
            "may legitimately fall on some of these rows."
        ),
        proof_points=(
            "Record the before/after numbers in docs/seo/decision-log/ so the next agent can tell "
            "whether this actually worked instead of re-running it blind."
        ),
        cta="Every page touched must have exactly one primary CTA aimed at a business buyer.",
        internal_links=(
            "Every page touched must link to at least one commercial destination: /pricing, "
            "/features/*, /solutions/* or /compare/*."
        ),
        success_metric=(
            "Measured by visit-to-signup rate and signup-to-paid rate for the affected pages, NOT by "
            "sessions. Record the before/after in docs/seo/decision-log/."
        ),
        effort=effort,
        notes=(
            "Read docs/seo/UNIVERSAL_AGENT_PROMPT.md and docs/seo/organic-growth-agent-runbook.md "
            "before starting — they define how SEO work is executed and logged in this repo."
        ),
    )


def write(path, rows):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=FIELDS, quoting=csv.QUOTE_MINIMAL, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    print(f"{path.name}: {len(rows)} rows")


if __name__ == "__main__":
    write(OUT_DIR / "seo-competitor-attack-board-2026-08.csv", COMPETITOR_ROWS)
    write(OUT_DIR / "seo-organic-growth-board-2026-08.csv", GENERAL_ROWS)
