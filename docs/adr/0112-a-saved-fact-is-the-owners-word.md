---
status: accepted
---

# A saved fact is the owner's word: no source, confirmation or confidence

Slice 30 in round 3. The old store records where each of a piece's facts came from: a `sources` record on the facts, with a kind (the owner, a note, a document, a photograph, a demo), a reference and a time of confirmation for each fact. Its Listing details widget has an Owner answer button, a source chip and an Unconfirmed item, its publish gate refuses a fact without a source, and its intake skill drafts a Source column. Some facts also carry a confirmation of their own: `care_confirmed`, a making method that starts as `unconfirmed`, and an `origin_confidence`.

On 13 December 2026 the owner said that the facts form holds no proofs: a fact in the form is the owner's answer, and a checked one. One person is both the operator and the owner, so a source on each fact is extra form for that person, and it vouches for nothing they haven't already vouched for by typing it.

## What this means

- The shared `ProductDetailsV1` has no `sources` record, no `FactSource` and no list of source kinds. It will have no `care_confirmed` and no `origin_confidence`, and a blank making method means not stated, so it has no `unconfirmed` default.
- The facts route's body and answer say nothing about where a fact came from (ADR 0111).
- The facts form (slice 31) has no Owner answer button, no source chip, no Unconfirmed item and no reference field.
- The publish gate (slice 32) reads values alone: a claim word on a piece's page needs its fact filled in, not a source for it.
- The intake skill (slice 34) drafts values alone: no Source column and no line of the owner's answers.
- A photograph's notes stay: its alt text, its kind of shot, whether it shows the actual piece, and its source, licence, credit and whether the licence asks for a credit. They say what a shopper sees and whose photograph it is, not who vouched for a fact. The owner chose on 13 December 2026 to keep the credit fields.

## The old tests

An old case whose point is a source, a confirmation, a confidence or a demo mark is deleted in the lesson that brings its file, not skipped, since it would never run. A line that only gave a fact a source inside a case about something else is deleted, and the case stays. Lesson 104 deletes the old `details.test.ts` case "accepts a source only for a fact that exists", the lines of its defaults case that read a source, a confirmation and a confidence, and the source lines of `contracts/product-details.test.ts` and `http/product-details.spec.ts`.

## Considered options

- The old store's sources whole. It suits a store whose facts come from many people; here one person types every fact.
- Sources kept in the schema but hidden from the form. Every save would write an empty record, and the gate would have nothing to check.
