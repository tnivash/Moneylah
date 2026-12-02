# Moneylah!

[![CI](https://github.com/tnivash/Moneylah/actions/workflows/ci.yml/badge.svg?branch=ios)](https://github.com/tnivash/Moneylah/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/tnivash/Moneylah)](https://github.com/tnivash/Moneylah/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A private, on-device income, expense and budget tracker for iPhone and iPad, built with React Native (Expo) and TypeScript.

It follows Apple's [Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/liquid-glass) guidance by using the system tab bar, navigation bar buttons and controls. Glass is kept to navigation and actions; content cards stay solid.

## Branches

- `ios` (default): the iPhone and iPad app
- `Android`: the same app with Android support added

Clone with `-b Android` to get the Android version.

## Features

- Expenses, income and transfers, with categories and subcategories, including common Singapore bills and installments
- Note suggestions from your earlier notes
- List and calendar views
- Weekly, monthly and yearly statistics
- Accounts, net worth, credit card statements and payments
- Monthly budgets
- Lending and borrowing, with return dates and reminders
- A chosen cycle start day, such as payday, for budgets and monthly totals
- Multiple currencies with daily exchange rates (or your own), converting as you type
- Face ID / passcode lock
- Light, dark or automatic theme, and 12- or 24-hour time
- Clear all data in one step, keeping your settings
- Spending analytics by category, with changes, daily averages and subcategories
- Budget left and a month-end spending projection
- Excel and CSV export, manual backup to iCloud Drive and restore
- Automatic daily backups on the phone, kept up to date through the day, plus a copy before clearing or restoring data
- Recovery from a backup if the saved records can't be opened
- Reminders on credit card payment due dates
- Home screen and Lock Screen widgets, with your choice of main number, details and style
- Optional automatic copy to your own Google Sheet
- "Add Transaction" shortcut for Back Tap, the Action button and Siri

Not included yet: iCloud sync and automatic iCloud backup (both need a paid Apple Developer account), and viewing your data on a PC over Wi-Fi.

## Install on Android

![Install Moneylah on Android in three steps: download the APK, allow unknown apps, tap Install then Open](assets/android-install.svg)

A ready-made APK is on the `Android` branch. It is version 1.1.0 for 64-bit ARM phones, signed with the debug key, so treat it as a test build.

1. On your phone, open [apk/Moneylah.apk](https://github.com/tnivash/Moneylah/blob/Android/apk/Moneylah.apk) and tap the download button.
2. Open the downloaded file. If Android asks, allow your browser or Files app to install unknown apps.
3. Tap **Install**, then **Open**.

To build the Android app yourself, see the Android section of the README on the `Android` branch. For iPhone and iPad, see Run it below.

## How to use

![How to use Moneylah: add accounts, record transactions, set your cycle, add budgets, check stats, back up](assets/how-to-use.svg)

1. **Add your accounts.** On the Accounts tab, tap + and add your bank accounts, cash and cards.
2. **Record transactions.** On the Transactions tab, tap + and enter the amount, category and account. Switch between List and Calendar at the top; in Calendar, + adds to the selected day.
3. **Set your cycle.** On the Budgets tab, tap Cycle starts on and pick a day, such as payday. Monthly totals and budgets reset on that day.
4. **Add budgets.** On the Budgets tab, tap + to set a monthly limit for a category.
5. **Check your spending.** The Stats tab shows weekly, monthly and yearly totals and spending by category.
6. **Back up.** In Settings > Your data, tap Back up to a folder (Android) or Back up to iCloud Drive (iPhone). Backups are not automatic. Use Restore from backup to bring them back.
7. **Lock the app.** In Settings > Privacy, turn on the app lock.
8. **Add the widget.** Long-press your home screen, add a widget and choose Moneylah!.

## Run it

Needs a Mac with Node 24 or later and Xcode. Expo Go is not enough, because the widget and Face ID need a native build.

```sh
git clone https://github.com/tnivash/Moneylah.git
cd Moneylah
npm install
npm run ios                      # builds and opens the simulator
EXPO_PUBLIC_DEMO=1 npm run ios   # same, with sample data on a fresh install
```

Sample data can also be loaded from Settings in development builds.

`app.json` turns off Expo's precompiled iOS modules. With them on, the app crashed at launch because `React.framework` was missing, so the first native build compiles from source and takes longer.

## Back Tap

Double-tap the back of an iPhone to start a new transaction:

1. In the Shortcuts app, tap +, add the Moneylah! action **Add Transaction**, and close it.
2. In iPhone Settings, open Accessibility > Touch > Back Tap > Double Tap and choose that shortcut.

The action is defined in `plugins/shortcut/`. Back Tap needs a real iPhone.

## Check it

```sh
npm test            # money, balances, card cycles, CSV and backup logic
npm run typecheck
```

## Run on your own iPhone

1. In `app.json`, check `ios.appleTeamId` and the three identifiers (app, widget and app group). To use another Apple account, change all four.
2. Run `npx expo prebuild --platform ios --clean`.
3. Open `ios/Moneylah.xcworkspace` in Xcode and choose your team for both targets.
4. Run `npx expo run:ios --device --configuration Release` so the app works without the dev server.

With a free Apple account the install stops opening after 7 days. Run step 4 again to renew it, without deleting the app, so your records are kept.

The `ios/` folder is generated from `app.json`, so don't edit it by hand.

## Layout

| Folder        | Contents                                   |
| ------------- | ------------------------------------------ |
| `src/core`    | Pure logic with no React Native imports    |
| `src/data`    | SQLite storage and app state               |
| `src/app`     | Screens (expo-router)                      |
| `src/ui`      | Shared components and app lock             |
| `src/widgets` | Home screen and Lock Screen widgets        |
| `tests`       | Tests for `src/core`                       |

## Data and privacy

Records are stored in a local SQLite database. The app makes network requests for exchange rates from [Exchange Rate API](https://www.exchangerate-api.com), when you use more than one currency. It sends your main currency code, never your records, and can be turned off under Settings > Currencies and rates. If you set up Google Sheets backup under Settings, it also sends your records to the Apps Script web app in your own Google account. That link and its key stay on the device and are left out of backup files. Automatic backups are kept in the app's own storage on the phone. The app lock hides the screens; it does not add encryption beyond what iOS provides. Backup and CSV files are not encrypted.

Amounts are stored as whole numbers in each currency's smallest unit, to avoid rounding errors.

## Contributing

Bug reports and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. To report a security problem, follow [SECURITY.md](SECURITY.md).

Changes in each version are listed in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
