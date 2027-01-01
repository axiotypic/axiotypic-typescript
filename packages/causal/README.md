# @axiotypic/causal

Check which measured variables to adjust for when estimating a total effect. The total effect includes both a direct
effect and any effect that passes through other variables. The answers depend on the arrows you supply. The package
does not learn arrows from data or estimate the size of an effect.

## Check a choice

Suppose prior grade affects both who receives tutoring and how well a student scores. Tutoring also affects the
score through practice. Students may reply to a survey because they received tutoring or because of their score.

```ts
import { readDagitty } from '@axiotypic/causal'

const study = readDagitty(`dag {
  Tutoring [exposure] Score [outcome] "Prior grade" [adjusted]
  "Prior grade" -> {Tutoring Score}
  Tutoring -> Practice -> Score
  Tutoring -> Score
  {Tutoring Score} -> Reply
}`)

const question = study.graph.totalEffect('Tutoring', 'Score')
question.checkAdjustment(study.adjusted).valid // true
question.minimalAdjustmentSets(10).sets // [['Prior grade']]
question.checkAdjustment(['Prior grade', 'Practice']).diagnostics[0]?.code // 'BlockedCausalPath'
```

- With no adjustment, the path `Tutoring <- Prior grade -> Score` stays open. An `OpenBackDoor` finding gives the
  path and the measured variables that could block it. The same code covers reversed causation. Follow the arrows
  to see whether the outcome can cause the treatment.
- Adjusting for practice blocks part of the effect we want to measure. Adjusting for a result of practice or of
  the score can also bias the comparison.
- The arrows in `Tutoring -> Reply <- Score` meet at a common result, called a collider. Restricting the comparison
  to students who replied can create an association. Adjusting for a result of the reply can open the same path.

Each finding gives a code, a message and the variables involved. Where a path explains the finding, `path` lists the
steps in traversal order. Each item in `arrows` points from parent to child, even on a backward step. For an
`OpenedCollider` finding, `openingRoutes` traces each collider to an adjusted variable that opens the path.

A check passes if every finding is advisory. `NoCausalPath` means the graph implies a zero total effect.
`TreatmentDescendant` warns that the variable follows treatment. Check each proposed set as a whole, since adding
a variable can both block one path and open another. The [adjustment criterion](https://arxiv.org/abs/1203.3515)
allows some descendants of the treatment.

## Find sets and conditional independencies

- `hasAdjustmentSet()` tests whether any measured set works. Both endpoints must be measured.
- `minimalAdjustmentSets(limit)` lists sets where removing any member would invalidate the choice. Sets can have
  different sizes. With a complete search, `[[]]` means no adjustment is needed and `[]` means no measured set works.
- `optimalAdjustmentSet()` checks the parents of the outcome and the variables that carry the effect. It excludes
  the treatment and forbidden variables. It returns `null` if there is no causal path or the choice fails, for
  example because a required parent is hidden. [Optimality](https://doi.org/10.1111/rssb.12451) concerns the
  variance of a least-squares estimate in a large sample under a fully observed linear model.
- `graph.isDSeparated(first, second, given)` checks whether conditioning on `given` blocks every path between the two
  variables. `graph.impliedIndependencies(limit)` lists each pair of measured variables that the graph implies are
  independent given some measured set. It gives one smallest such set per pair. Earlier declarations break ties.

Both list methods take a nonnegative integer limit. Check `isComplete` before treating a list as exhaustive.
A zero limit still tests whether any results exist. If either endpoint is hidden, the adjustment search reports
`LatentEndpoint` and marks the list incomplete.

## Build a graph

```ts
import { Dag } from '@axiotypic/causal'

const graph = new Dag(
  ['T', 'Y', { name: 'U', latent: true }],
  [{ from: 'U', to: 'T' }, { from: 'U', to: 'Y' }, { from: 'T', to: 'Y' }],
)
graph.canReach('T', 'Y') // true
graph.totalEffect('T', 'Y').hasAdjustmentSet() // false
```

Names are case-sensitive. Declare every variable once, including isolated variables. The graph rejects unknown
endpoints, repeated arrows, self-loops and directed cycles. `variables` keeps declaration order. In
`topologicalOrder`, every parent comes before its children. `parents` and `children` follow arrow order.
`ancestors` and `descendants` list reachable variables nearest first and exclude the starting variable.

## Supported DAGitty text

`readDagitty` accepts one `dag { ... }` block. It keeps the graph separate from roles and drawing instructions.

- Use `->` and `<-`, chains and groups. An arrow between groups connects every member of one to every member
  of the other. Separate statements with spaces, tabs, line breaks or semicolons.
- Bare names use ASCII letters, digits, underscores and periods, with an optional leading minus. Double quotes
  allow spaces and Unicode. Use `\"` for a quote. Other backslashes stay literal. Names cannot be blank, end in
  a backslash, contain control characters or use `graph`, `node` or a name reserved by JavaScript's Object prototype.
- Variable properties are `latent`, `exposure` or `e`, `outcome` or `o`, `adjusted` and `pos="1.5,-2"`. Repeated
  declarations combine roles. The last position wins. Coordinates must be finite decimals without exponents.
- A bracket after a chain applies to the arrow. Only `pos` is allowed there. The reader checks arrow positions
  and graph bounding boxes such as `bb="0,0,3,4"`, then reports their omission in `notes`.
- The limits are 1,000,000 UTF-16 code units, 10,000 variables, 100,000 arrows after expansion and 64 nested groups.
  `DagittyFormatError` gives a one-based line and column. Columns count UTF-16 code units.

The [reference tests](test/reference.test.ts) use the [shared .NET cases](../../docs/study-designer-references.md).
The [API record](causal.api.md) lists the exports.
