"""Stable, machine-readable reason codes next to the Hebrew texts.

- skipped[].reason_code: why one change was not made (see README, "Reason codes").
- qa.reason_codes: the unique codes behind the grade, in the order of reasons_he:
  "check_<id>" for a failed QA check, then the reason_code of each requested change
  that was not made, then the code of each change made that is worth a look
  (Word insert_in_frame, PDF text_picture_effect).
- qa.note_codes: the notes that do not lower the grade.
"""

from __future__ import annotations

NOTE_FALLBACK_FONT_LINE = "fallback_font_line"
NOTE_FAUX_BOLD = "faux_bold"
NOTE_FALLBACK_DIGITS = "fallback_digits"
NOTE_SCANNED_PAGES = "scanned_pages"
NOTE_REPAIRED_FILE = "repaired_file"
NOTE_RESTRICTIONS_DROPPED = "restrictions_dropped"


def grade_codes(failed_check_ids: list[str], skipped: list[dict], cautions: list[dict] | None = None) -> list[str]:
    """`cautions`: changes that were made but are worth a look (Word:
    insert_in_frame; PDF: text_picture_effect); after the skipped ones."""
    codes = [f"check_{cid}" for cid in failed_check_ids]
    codes.extend(str(s.get("reason_code") or s.get("reason") or "unknown") for s in skipped if s.get("requested"))
    codes.extend(str(c["reason_code"]) for c in cautions or [])
    return list(dict.fromkeys(codes))
