// The two screens the About editor draws the page for (ADR 0175), each as wide in px as the page is
// drawn, under the name of its tab.
export const SCREENS = {
  laptop: { name: "Laptop", width: 1440 },
  phone: { name: "Phone", width: 390 },
} as const
export type Screen = keyof typeof SCREENS

/** The screen the editor opens on: a phone's where Admin draws itself for a narrow screen. */
export const firstScreen = (): Screen =>
  window.matchMedia("(min-width: 1024px)").matches ? "laptop" : "phone"
