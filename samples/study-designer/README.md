# Study Designer

This is the browser version of the [.NET Study Designer sample][original]. It runs entirely in TypeScript.
The app keeps your entries in memory as you switch pages. Reloading starts a new study.

- **Power and assurance** at `/power` currently compares the precision of different sample sizes.
  The standard error describes how much the estimate would vary across repeated studies.
  For two groups of 64 people and a score standard deviation of 10 points, it is 1.77 points.
  For paired changes, enter the standard deviation of the changes within pairs.
- **Causal graph** at `/causal` starts with the seven-variable tutoring example. Edit the graph or start
  a new one. Choose a cause, an outcome and the variables to adjust for. The [causal package][causal]
  checks whether this choice allows you to estimate the total effect under the assumptions in the graph.

## Edit a causal graph

Add up to 15 variables. Names must be unique ignoring case and can have up to 40 characters.
Use **Selection** to reach an item even if another covers it. Clear **Measured** to mark a variable as
hidden. Only measured variables other than the cause and outcome can be adjustment variables.

| Action | How to do it |
| --- | --- |
| Select and edit | Click an item or Tab to it and press Enter. Press Enter again to edit the name or effect. |
| Move a variable | Drag it or use the arrow keys. Hold Shift for a larger step. Escape cancels a drag. |
| Draw an arrow | Drag the plus on a variable to another variable, or use **Add arrow** and choose both ends. |
| Reconnect an arrow | Drag either end of a selected arrow, or change **From** or **To**. The effect stays the same. |
| Reverse or delete | Select the arrow and press R to reverse it. Delete removes an arrow or a variable and its arrows. |
| Arrange | Place each cause above its effects. Moving variables leaves the results unchanged. |
| Undo or redo | Use Ctrl or Command with Z to undo. Add Shift to redo. Opening a graph also counts as an edit. |

Each arrow gives the change in the effect variable, in standard deviations, for a one-standard-deviation
increase in its cause. Enter a value from −2 to 2. A new arrow starts at 0.2. An arrow that would make a
loop leaves the graph unchanged. The editor shows the path that would close the loop.

## Exchange graphs

Use **Save graph** to download a version 1 `study-designer-causal-graph` JSON file for the
[Windows app][files]. It keeps the names, measured states, positions, arrows, effects, cause, outcome,
adjustments, number of people and target power. You can save a study before you finish choosing the variables.

Use **Open** to choose a UTF-8 file or paste JSON or [DAGitty text][causal]. The limit is 1,000,000 bytes.
The reader rejects duplicate JSON keys, unknown fields and missing references. DAGitty stores no effects,
so check the initial value of 0.2 on each arrow. The editor fits a complete set of positions to the canvas.
If any are missing, it arranges the whole graph. With multiple exposures or outcomes, the editor uses the
first declared variable in each role.

## Run locally

Use Node.js 26 and the pnpm version in the root `package.json`. Run these commands at the repository root.

```shell
pnpm install --frozen-lockfile
pnpm --filter study-designer dev
```

Open the local URL that Vite prints. The root path opens `/power`.

## Build and serve the static files

```shell
pnpm build
pnpm --filter study-designer preview
```

The preview serves `samples/study-designer/dist`. To use another static host, serve the contents of that
directory at the site root. Return `index.html` for `/power` and `/causal` so that both links work on a
fresh visit or reload. Serve the files under `/assets/` directly, including the worker script.
The host needs no .NET or Node.js runtime.

## Test the sample

```shell
pnpm check
pnpm exec playwright install --only-shell chromium firefox webkit
pnpm test:browsers
```

Node.js and the three browsers run the same tests of [the calculation](src/precision.ts) against the
[recorded .NET examples](../../docs/study-designer-references.md). [The worker](src/precision.worker.ts)
calls that calculation. An edit stops the previous worker and discards any reply already on its way.
The graph tests check the [file format][files] and all 32 choices in the recorded tutoring study.
Playwright opens the built app in each browser to test routes, validation, pointer and keyboard edits,
undo and redo, and file uploads and downloads.

The app is a private workspace package. React and TanStack are dependencies of the sample alone.

[original]: https://github.com/axiotypic/axiotypic-dotnet/tree/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/samples/StudyDesigner
[causal]: ../../packages/causal/README.md
[files]: https://github.com/axiotypic/axiotypic-dotnet/blob/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/samples/StudyDesigner/src/StudyDesigner.Core/Causal/GraphFile.cs
