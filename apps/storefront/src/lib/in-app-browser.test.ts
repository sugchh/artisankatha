import { describe, expect, it } from "vitest"

import { inAppBrowserLine, inAppBrowserOf, payingInside } from "./in-app-browser"

// User agents as the apps sent them (Android and iOS), and two browsers of
// their own, which keep Continue with Google.
const INSTAGRAM_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/129.0.6668.81 Mobile Safari/537.36 Instagram 352.0.0.40.104 Android (34/14; 450dpi; 1080x2131; samsung; SM-A546E; a54x; s5e8835; en_IN; 650436781)"
const INSTAGRAM_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 351.0.0.30.104 (iPhone14,7; iOS 17_6; en_IN; en-IN; scale=3.00; 1170x2532; 645187421)"
const FACEBOOK_ANDROID =
  "Mozilla/5.0 (Linux; Android 13; RMX3511 Build/TP1A.220905.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/129.0.6668.81 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/484.0.0.66.109;]"
const FACEBOOK_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/482.0.0.39.105;FBBV/655880417;FBDV/iPhone14,7;FBMD/iPhone;FBSN/iOS;FBSV/17.6;FBSS/3;FBCR/;FBID/phone;FBLC/en_GB;FBOP/80]"
const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36"
const SAFARI_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1"

describe("inAppBrowserOf", () => {
  it("names Instagram's and Facebook's browsers on Android and iOS", () => {
    expect(inAppBrowserOf(INSTAGRAM_ANDROID)).toBe("Instagram")
    expect(inAppBrowserOf(INSTAGRAM_IOS)).toBe("Instagram")
    expect(inAppBrowserOf(FACEBOOK_ANDROID)).toBe("Facebook")
    expect(inAppBrowserOf(FACEBOOK_IOS)).toBe("Facebook")
  })

  it("names none for a browser of its own, or no user agent", () => {
    expect(inAppBrowserOf(CHROME_ANDROID)).toBeNull()
    expect(inAppBrowserOf(SAFARI_IOS)).toBeNull()
    expect(inAppBrowserOf(null)).toBeNull()
  })

  it("names Facebook's on an iPhone by the one mark that it can send alone, and counts Messenger's as Facebook's", () => {
    expect(inAppBrowserOf(APPS.Facebook["an iPhone, March 2026"])).toBe("Facebook")
    expect(inAppBrowserOf(NEITHER_APP["Messenger on Android"])).toBe("Facebook")
  })
})

describe("inAppBrowserLine", () => {
  it("says Google sign-in does not work there, naming the app, and what to do instead", () => {
    expect(inAppBrowserLine("Instagram")).toBe(
      "Google sign-in doesn't work inside Instagram. Use your email, or open this page in your browser."
    )
    expect(inAppBrowserLine("Facebook")).toMatch(/inside Facebook\./)
  })
})

// User agents that others published, each whole and as the app sent it. ADR 0212 names where each stands.
const APPS = {
  Instagram: {
    "Android, January 2026":
      "Mozilla/5.0 (Linux; Android 16; SM-S938U Build/BP2A.250605.031.A3; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/142.0.7444.102 Mobile Safari/537.36 Instagram 408.0.0.51.78 Android (36/16; 450dpi; 1080x2340; samsung; SM-S938U; pa3q; qcom; en_US; 832162521; IABMV/1)",
    "an iPhone, October 2026":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 26_5_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/23F84 Instagram 444.0.0.31.65 (iPhone18,3; iOS 26_5_2; en_US; en; scale=3.00; 1206x2622; IABMV/1; 1047335181) NW/7 Safari/604.1",
  },
  Facebook: {
    Android:
      "Mozilla/5.0 (Linux; Android 14; SM-A146U Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/122.0.6261.88 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/453.0.0.40.107;]",
    "an iPhone, March 2026":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/23D8133 Safari/604.1 MetaIAB Facebook",
    "an iPhone, by its other marks":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 12_4_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/238.0.0.50.115;FBBV/171859800;FBDV/iPhone9,3;FBMD/iPhone;FBSN/iOS;FBSV/12.4.1;FBSS/2;FBID/phone;FBLC/en_US;FBOP/5;FBRV/172564136;FBCR/AT&T]",
    "Facebook Lite, on a phone in Hindi":
      "Mozilla/5.0 (Linux; Android 12; LAVA LXX501 Build/SP1A.210812.016; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/122.0.6261.119 Mobile Safari/537.36[FBAN/EMA;FBLC/hi_IN;FBAV/396.0.0.9.115;]",
  },
} as const
const NEITHER_APP = {
  "Chrome on Android": CHROME_ANDROID,
  "Safari on an iPhone": SAFARI_IOS,
  "Chrome on a laptop":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36",
  "Messenger on Android":
    "Mozilla/5.0 (Linux; Android 12; moto g 5G (2022) Build/S1SAS32.47-77-9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/111.0.5563.116 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/402.0.0.11.101;]",
  "Threads on Android":
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36 Barcelona 355.0.0.39.109 Android (34/14; 420dpi; 1080x2205; Google/google; Pixel 8; shiba; shiba; en_US; 657318936)",
  "Facebook's own crawler":
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "no user agent": null,
} as const

describe("payingInside", () => {
  it.each(
    Object.entries(APPS).flatMap(([app, sent]) =>
      Object.entries(sent).map(([where, userAgent]) => [app, where, userAgent] as const)
    )
  )("names %s by what it sends: %s", (app, _where, userAgent) => {
    expect(payingInside(userAgent)).toBe(app)
  })

  it.each(Object.entries(NEITHER_APP))("names neither app for %s", (_browser, userAgent) => {
    expect(payingInside(userAgent)).toBeNull()
  })
})
