---
status: accepted
---

# A form's server action answers what happened, through the old store's guard

Since lesson 10, Add to bag has been a plain form whose server action returns nothing. A refused piece and a failed request look the same as a press that worked: the page draws again and nothing says why. A press while the first one is on its way posts a second time. Lesson 71 makes the buy row answer, and every later form (the bag's lines, Register, Sign in, the checkout) follows the same pattern.

- A form's action returns a state, and the form reads it with React's `useActionState`: what the action answered, and whether a press is on its way. React's docs give this hook for a form that shows a server's answer. `useFormStatus`, which `SubmitButton` reads, tells a button that its form is on its way, but carries no answer.
- The answer's words are written on the server, so an island renders a sentence and imports no rule.
- The old store's guard comes whole: `lib/action-state.ts` with its test, and `lib/hydrated.ts`. `useActionState` throws a rejected action into the page's error boundary. The guard turns two errors from the browser into the form's own answer instead: a page left open across a deploy calls an action the new build no longer has (the old ADR-113), and a request with no answer is the browser's `TypeError` (the old ADR-330). Any other error still reaches the boundary.
- The guard wraps the action only once the page has hydrated. Before that, React posts the form as a plain one, so the form works before its script arrives.
- The answer's notice is the old store's `ActionFailure` on its `Notice`. The old `notice.tsx` builds its four kinds with `cva`, which this repo doesn't have. Here they are a table of finished class strings, as `button-variants.ts` keeps the buttons' (ADR 0036).

## Considered options

- `useActionState` through the old guard, chosen.
- `useActionState` alone. Rejected: a dropped connection takes the shopper to "Something went wrong" and throws away what they typed. The old store's audit found that on every form (its ADR-330).
- `useFormStatus` and a `void` action, as today. Rejected: it can show "Adding" but not why a piece didn't go in.

## Consequences

- An island that posts a form imports `useGuardedActionState` and a failure builder, and shows its answer in a status region that is there before any answer.
- The old repo's component tests for the bag, the checkout and the account's forms render these notices, so they come in their own lessons unchanged.
