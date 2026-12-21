# How to get the app onto iPhone and Mac

Checked 21 December 2026. Numbers in [ ] are sources at the bottom. **(U)** = not confirmed with Apple.

## Recommendation
1. **Mac:** Use the app as it is built now, with ad hoc signing on your own Mac. It costs nothing.
2. **iPhone:** Get Xcode and try the app with a free Apple account. It has to be built and installed again every 7 days.
3. **If that becomes too much trouble, or you want push?** Buy the Apple Developer Program (99 USD per year) and use internal TestFlight.
4. **Do not go for the App Store now.** Apple writes that finance apps should be submitted by the financial company itself, not by a private individual [7].

## The options

| Route | Price | Works | Does not work / limits |
|---|---|---|---|
| Free account + Xcode | 0 DKK | Your own iPhone, local notifications (U), background modes [2] | Expires after 7 days. At most 3 devices, 3 apps per device and 10 App IDs [1]. No push [2] |
| Paid account + Xcode | 99 USD/year [3] | As above, plus push [2] | The installation lasts longer, normally 1 year (U) |
| TestFlight, internal | Included in the 99 USD | Up to 100 people on your own developer team [5] | Each build works for 90 days [5] |
| TestFlight, external | Included in the 99 USD | Up to 10,000 testers [5] | The first build must be approved by Apple [5] |
| Hidden link (unlisted) | Included in the 99 USD | App Store app that can only be found through a link [6] | Must go through App Review. Beta versions are rejected, and anyone with the link can download it [6] |
| App Store | Included in the 99 USD | Everyone can download it | Full App Review, see below |
| Mac, ad hoc | 0 DKK | Your own Mac | Cannot be notarized [8]. Downloaded on another Mac, it is stopped |
| Mac, Developer ID | Requires a paid account | Other Macs, when the app is also notarized [8] | The first time, macOS asks whether you want to open it [9] |

**Age and price:** You must be of legal age in your country. If you are not, a parent can enroll and share their account [4]. The price is shown in local currency at enrollment [3]; the amount in Danish kroner is (U). Students do not get a discount or fee waiver as individuals [3][10].

## Steps
1. Get Xcode 27.3, the newest finished version [11]. It is 3.2 GB in the Mac App Store and requires at least macOS 26.6 and M1 [12], so it can run on this Mac. The iOS simulator is downloaded separately, about 8 GB (U, figure from a blog). 57 GB free should be enough (U).
2. Sign in to Xcode with the Apple account. Without a membership it says "Personal Team" [1].
3. Connect the iPhone, turn on Developer Mode on it [13], and run the app from Xcode.
4. With a paid account: create the app in App Store Connect, upload a build, and add yourself as an internal tester.

## Push and notifications
- **Push** requires a paid account [2], push turned on in the app, a device code (token) and a server that sends to Apple with an APNs key [14].
- **Without push**, the app can fetch data in the background itself and show a local notification. Background modes are allowed on a free account [2]. However, iOS decides the time and does not promise it [15]. So do not use it for anything urgent, such as "close the position now".

## If another Mac needs the app
A downloaded app without notarization is stopped. Apple describes a way around it: System Settings > Privacy & Security > "Open Anyway" [9], which is shown for about an hour [16]. But in an independent test on macOS 26.6.1, the system wanted to move a downloaded ad hoc app to the Trash [17]. macOS 27 is (U). It is better to build it on the other Mac, or to use Developer ID.

## Rules if the App Store becomes relevant [7]
- **Finance (3.2.1 viii, 5.1.1 ix):** Apps for trading, investing or money management should come from the company behind them and have the necessary permissions. The app only shows data, but it is (U) whether Apple exempts it. CFD and forex trading requires a license (3.2.2 viii).
- **More than a website (4.2):** The built-in web pages are a weak point.
- **Login (2.1):** Apple must have a demo account. A built-in demo requires Apple to say yes first.
- **Account (5.1.1 v):** If an account can be created in the app, it must also be possible to delete it there. The app only has login.
- **Name (4.1 c, 5.2.1):** Do not use FTMO in the name, icon or description without permission.
- **News (5.2.2):** You must have the source's permission to show the content and be able to document it.
- External TestFlight is also measured against the App Review rules [5].

## Sources
- [1] https://developer.apple.com/help/account/basics/about-your-developer-account/
- [2] https://developer.apple.com/help/account/reference/supported-capabilities-ios/
- [3] https://developer.apple.com/help/account/membership/program-enrollment/
- [4] https://developer.apple.com/programs/enroll/
- [5] https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/
- [6] https://developer.apple.com/support/unlisted-app-distribution/
- [7] https://developer.apple.com/app-store/review/guidelines/
- [8] https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution
- [9] https://support.apple.com/en-us/102445
- [10] https://developer.apple.com/help/account/membership/fee-waivers/
- [11] https://developer.apple.com/news/releases/
- [12] https://apps.apple.com/us/app/xcode/id497799835
- [13] https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device
- [14] https://developer.apple.com/documentation/usernotifications/registering-your-app-with-apns and https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns
- [15] https://developer.apple.com/documentation/backgroundtasks/bgtaskrequest/earliestbegindate
- [16] https://support.apple.com/guide/mac-help/mh40617/mac
- [17] https://eclecticlight.co/2026/08/11/how-can-you-run-code-that-hasnt-been-notarised/
