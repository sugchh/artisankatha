import { describe, expect, it } from "vitest"

import { inAppBrowserLine, inAppBrowserOf } from "./in-app-browser"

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
})

describe("inAppBrowserLine", () => {
  it("says Google sign-in does not work there, naming the app, and what to do instead", () => {
    expect(inAppBrowserLine("Instagram")).toBe(
      "Google sign-in doesn't work inside Instagram. Use your email, or open this page in your browser."
    )
    expect(inAppBrowserLine("Facebook")).toMatch(/inside Facebook\./)
  })
})
