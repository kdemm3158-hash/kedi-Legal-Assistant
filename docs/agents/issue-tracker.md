# Issue tracker: Local Markdown

Issues and specs for this repository live as Markdown files in `.scratch/`.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`.
- The specification is `.scratch/<feature-slug>/spec.md`.
- Implementation issues are individual files under `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`.
- Record triage state in a `Status:` line near the top of each issue file.
- Append discussion under a `## Comments` heading.

## Skill operations

- To publish an issue, create the appropriate file below `.scratch/<feature-slug>/`.
- To fetch a ticket, read the path or issue number provided by the user.
- A wayfinding map lives at `.scratch/<effort>/map.md`; child tickets live under `.scratch/<effort>/issues/`.
- Wayfinding tickets use `Type: research|prototype|grilling|task`, `Status: claimed|resolved`, and optional `Blocked by: NN, NN` metadata.
