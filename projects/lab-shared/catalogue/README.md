# space-core-lab-catalogue

The laboratory-catalogue rules the **dashboard** (a lab's own catalogue) and the
**portal** (the platform master catalogue) must agree on. Framework-free: plain
functions each app calls from its own components.

| Module | Rule |
|---|---|
| `quick-parameter` | "Create a parameter from this test": takes the test's code and name; waits for a code rather than guessing one. Both APIs resolve the inline parameter by code — an existing one is linked untouched, never overwritten. |
| `parameter-links` | Moving a linked parameter by one place; spotting a duplicate by id, or by code for a row not created yet. |
| `catalogue-import` | Import payload (`all` OR categories, never both), what can be imported, the summary lines and drift. |

```bash
npx ng test space-core-lab-catalogue --watch=false
```

When one of these rules changes, both apps change with it — that is the point of
the library. A screen that re-implements one locally is the drift this exists to
prevent.
