# space-lab-reports

The laboratory result report — its look and its page — shared by the dashboard
(a lab's letterhead, templates, visit reports) and the portal (the platform's
ready designs), so both draw exactly the same report.

- `report-design.models.ts` — template settings, the letterhead, the report data.
- `lab-report-sheet` — the page itself; `ReportOutput` prints it and exports a PDF.
- `lab-letterhead-designer`, `lab-report-settings`, `lab-report-preview` — the
  designer pieces both apps build their screens from.

The copy is transloco keys under `reportDesign.*`, which every app using the
designer carries in its own bundles. Its Tailwind classes need an `@source` line
for `libs/space-lab-reports/src` in that app's `styles.scss`.
