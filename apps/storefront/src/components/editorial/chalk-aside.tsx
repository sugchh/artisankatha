// The chalk aside (DESIGN.md): a warm Hinglish line in Kalam 700, in neem, standing straight. One a
// page at most beside the footer's, never on a fact, and the page reads the same without it. Its
// words come from a closed list, one for each page state that has one, so no page writes its own.
// Each slice that brings a page state brings its line here.
const ASIDES = {
  homeNewestBatch: "Ek dum fresh!",
  craftPage: "Aaiye, dekhiye!",
  piecePage: "Achha chunaav!",
  emptyBag: "Thaila khaali hai",
  searchNoMatch: "Kuch nahi mila",
  confirmation: "Shukriya ji!",
  help: "Poochhiye ji!",
  // Not a page's but the shell's: the footer's sign-off, under every page.
  footer: "Phir milenge!",
} as const

const CHALK = "font-hand text-chalk text-neem"

/** The aside for a page state, marked as Hinglish written in Latin letters. */
export function ChalkAside({ state }: { state: keyof typeof ASIDES }) {
  return (
    <p lang="hi-Latn" className={CHALK}>
      {ASIDES[state]}
    </p>
  )
}

/**
 * About's greeting, the one aside that is the operator's to type and so on no list. It may greet in
 * any language, such as "Vanakkam!", so it carries no language mark (ADR 0175).
 */
export function ChalkGreeting({ words }: { words: string }) {
  return <p className={CHALK}>{words}</p>
}
