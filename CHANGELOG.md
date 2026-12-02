# Changelog

Notable changes to Moneylah!. Versions follow [Semantic Versioning](https://semver.org).

## [1.2.0] - 2026-12-02

### Added

- Theme setting: automatic, light or dark
- Time format setting: 12-hour or 24-hour
- Clear all data, keeping your settings
- Note suggestions from your earlier notes when adding a transaction
- Widget settings: choose the main number, extra figures, budget bar and a green or light and dark style
- A redesigned widget, and a Lock Screen widget on iPhone
- Automatic daily backups on the phone, plus a copy before clearing or restoring data
- A recovery screen, to restore a backup when the saved records can't be opened
- Reminders on credit card payment due dates, which can be turned off

### Fixed

- Google Sheets backup leaves no old cells behind after a smaller backup
- Lending to an archived person no longer creates a duplicate
- Loans dated in the future get their due date reminder straight away
- Recording a repayment leaves an archived person archived
- Reversing the direction of a saved loan updates its label in exports
- An account with spending or income can no longer become a Lent & borrowed account
- Back Tap and the Add Transaction shortcut now open a new transaction when the app is already running
- Exports and backups are fully written before they are shared or reported as saved
- The day's automatic backup includes changes made after opening the app
- The widget updates on the day of a transaction dated ahead

## [1.1.0] - 2026-11-27

### Added

- Lending and borrowing, with return dates and reminders
- Excel export, alongside CSV
- Optional automatic copy to your own Google Sheet
- Money in hand on the home screen widget
- Automatic type checks and tests on GitHub

### Fixed

- Misplaced grouping marks in typed amounts are rejected. Before, a device using a decimal point read `12,50` as 1,250.00.

## [1.0.0] - 2026-11-27

First release: expenses, income and transfers, accounts and credit cards, budgets, statistics and analytics, multiple currencies, app lock, CSV export, backup and restore, a home screen widget and an "Add Transaction" shortcut.

[1.2.0]: https://github.com/tnivash/Moneylah/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/tnivash/Moneylah/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/tnivash/Moneylah/releases/tag/v1.0.0
