# Check-in · Student wellbeing

A daily wellbeing check-in for students. Log how the day felt, track habits, run focus
sessions, and look for patterns in your own data. The app also includes a breathing
exercise, reminders, and crisis contacts.

Built with plain HTML, CSS and ES modules. There is no framework and no runtime dependency.
The tests use Node's built-in test runner.

## Features

- **Pages with their own addresses.** Today, Habits, Journal, Trends, Focus, Breathe,
  Reminders, Settings and Get help, using hash routing.
- **Dashboard and goals.** A daily wellbeing score, weekly focus and habit goals, a seven-day
  habit grid, and a searchable journal.
- **Settings and data.** Light, dark or system theme, JSON export and import, and sample data.
- **Daily check-in.** Mood on a five-point scale, with each mood shown in its own colour.
  Sleep in half-hour steps, a water counter, habits you did today, and an optional note.
- **Mood-reactive backdrop.** The page's ambient colour shifts with the mood you choose.
- **Three palettes.** Sunset, Lagoon and Meadow, remembered per device.
- **Habits.** Add your own, tick them off daily, and remove them. Each habit keeps a colour
  of its own. Habit streaks feed into badges.
- **Focus timer.** A 25-minute, 50-minute or 5-minute session with a progress ring. Finished
  sessions are added to today's focus total. The timer uses absolute end times, so it stays
  accurate even when the tab is in the background.
- **Mood calendar.** A 12-week heatmap, with each day coloured by its mood.
- **Trends.** Streaks, averages, focus hours, and two 30-day charts. Missing days show as gaps.
- **Insights.** Plain-language observations from your own data, such as your best weekday,
  the effect of sleep on mood, or the effect of a habit. Each one needs a minimum sample
  before it appears, so the app doesn't overclaim.
- **Badges.** Six achievements. Earning one triggers a confetti burst and a message.
- **Breathing.** A guided box-breathing exercise with a growing and shrinking orb.
- **Reminders.** A daily nudge through browser notifications, with an on-page fallback.
- **Export.** Download all of your entries and habits as JSON.
- **Support.** Crisis contacts for India, with guidance for other countries.
- **Browser storage.** Everything stays in your browser, with export and import for backups.

## Architecture

```
js/logic.js       Pure domain rules: validation, streaks, heatmap, insights, badges, habits
js/storage.js     Storage adapter (LocalStore) and createStore()
js/chart.js       Dependency-free SVG line chart with gap handling
js/reminders.js   Reminder persistence and the pure isDue() scheduling rule
js/timer.js       Focus countdown based on absolute end times
js/effects.js     Confetti, skipped when the system asks for reduced motion
js/app.js         UI controller: wires the modules together, nothing more
css/styles.css    Design tokens, three palettes, light and dark themes, motion
test/             Unit tests for the pure modules (76 tests)
build.mjs         Produces one self-contained HTML file in dist/
```

The domain logic has no DOM access and reads the clock only when a date is passed in.
That makes it testable without a browser. The UI depends on the logic, not the other way round.

Storage sits behind a small interface: `getAll`, `put`, `getMeta` and `setMeta`. The UI never
touches `localStorage` directly, so a server backend could be added
without changing the UI.

## Decisions worth discussing

- **Badges are derived, not stored.** `earnedBadges()` is computed from the entries every time.
  The data stays the single source of truth, and there is no way for a stored badge to drift out
  of step with the data behind it.
- **Insights need evidence.** Each rule needs at least three days on each side of a comparison,
  and a difference of at least half a point before it says anything.
- **Streaks give a grace day.** If today isn't logged yet, the streak counts from yesterday, so it
  doesn't break at midnight before the user has had a chance to log.
- **Gaps, not zeros.** A missing day is `null`. Treating it as zero would make the charts lie
  and drag the averages down.
- **The timer uses absolute time.** It stores an end timestamp and recomputes the remaining time
  on each tick, instead of counting ticks, so background throttling can't make it run slow.
- **Habit ids are stable slugs with a suffix.** Two habits can share a name, and renaming
  one doesn't break old entries.
- **Bundled without a bundler.** `build.mjs` concatenates the modules into one script. It fails
  the build if any `import` or `export` is left in the output, so a broken single-file build
  can't go out silently.
- **Every element the UI uses is checked.** A quick script compares the IDs in `app.js` with those
  in `index.html`, so a typo can't fail silently in the browser.

## Running it

```bash
npm test          # 76 tests, no dependencies
npm run build     # writes dist/index.html, a single self-contained file
```

To run the development version, serve the folder with any static server
(for example `python3 -m http.server`) and open `index.html`. Modules need HTTP and
won't load from `file://`.

## Privacy

- Browser entries stay on the device. Clearing site data deletes them.
- Nothing is sent to third parties. Fonts load from Google Fonts.
- Export is a file you download yourself. It is never uploaded anywhere.

## Testing status

- **Tests:** 76 pass, including wiring and build checks. They cover validation, streaks, the heatmap, insights, badges,
  habits, the storage adapter, reminder timing and the focus timer.
- **Build:** the bundle is checked for syntax, and every element ID used by the UI exists in the HTML.
- **Not yet done:** the UI has not been run in a real browser. Clicking through every view, the
  confetti and the focus ring in Chrome, Firefox and Safari, and testing with a screen reader,
  are the next steps.

## Known limits

- **Reminders fire only while the page is open.** Background push needs a service worker and a
  push server.
- **No sync between devices.** Use export and import to move your data.

## What I would add next

1. A service worker and web push, so reminders work when the tab is closed.
2. Automated browser tests with Playwright for the form, focus timer and trends.
3. User accounts with a small backend, so data syncs between devices.
4. Sharing a weekly summary card as an image.
5. A calmer mode that reduces colour and motion for users who find it overwhelming.

## License

MIT
