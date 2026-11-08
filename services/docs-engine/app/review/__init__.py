"""Proposal review ("עין שנייה"): pages, words, crops and test mutations.

The review itself is done by Laravel with a vision model; the engine only
draws pages the way a person would see them, reads the text layer as a
helper (fingerprinting and anchoring, never as the source of truth: the
filled values of an e-signed, flattened proposal are often vector outlines
or sit under a white-out) and cuts zoomed crops for verification.
"""
