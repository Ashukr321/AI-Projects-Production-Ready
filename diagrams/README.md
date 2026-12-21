# Diagrams

The SVG diagrams in the project pages are built from the short text files here.
Don't edit `svg/` by hand: change a source and rebuild.

| Folder | What | Drawn by |
|---|---|---|
| `flows/*.flow` | step-by-step flows (one per request path, agent loop or state machine) | [Archify](https://github.com/tt-a1i/archify) `lifecycle` |
| `cycles/*.cycle` | true cycles of 3–8 steps, drawn as a circle, clockwise from the top | `build.py` itself, since Archify has no circular layout |
| root `README.md` tables | the project map | Archify `architecture` |

## Rebuild

Needs Python 3.10+ and Node.js 18+. Archify isn't a dependency of this repo:

```bash
python diagrams/build.py                          # shallow-clones Archify into your temp folder
python diagrams/build.py --archify ../archify     # or use a clone you already have (or set ARCHIFY_DIR)
python -m unittest discover -s diagrams           # checks the output
```

The build writes `svg/<name>-light.svg` and `svg/<name>-dark.svg`. Then it puts each diagram in its page as a
`<picture>` that follows the reader's light or dark theme. The original Mermaid diagram stays underneath, in a
collapsible "Text version". The build can be run again safely.

## Source format

`.flow` (one state per line: `id  type  Label | detail`; types are start, active, waiting, decision, success, failure, neutral, external):

```
title: Analysis request flow
page: 01-ai-resume-job-matcher
replaces: POST /analyses (resumeId, jobId)       # text inside the diagram this one replaces

queued   start    Analysis queued  | quota check, 202 + analysisId
extract  active   Extract JSON     | cache hit, else LLM
main: queued extract                              # the left-to-right main path
llm > tool : tool_call [dashed]                   # extra arrows: label, optional variant (emphasis, security, dashed)
```

`.cycle`:

```
title: Practice loop
page: 13-ai-personalized-tutor
replaces: Student->>API: next question            # or after: <start of a line>
center: Practice loop
step: Pick next item | due reviews + weak concepts
step: Answer | question from the bank
```

## Credit

Flow diagrams and the project map are made with [Archify](https://github.com/tt-a1i/archify) (Apache-2.0).
Its `LICENSE` and `NOTICE` are kept in `svg/` next to the files it produced. The SVGs include the Latin
subset of JetBrains Mono (SIL Open Font License 1.1), as Archify embeds it.
