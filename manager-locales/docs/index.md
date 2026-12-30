# `@rakun-kit/manager-locales` AI usage manual

This package contains optional manager UI language packs. English is already
built into `@rakun-kit/manager-react`; install this package only for additional
languages.

## Install and register Spanish

```sh
bun add @rakun-kit/manager-locales
```

```ts
import { rakunBootstrap } from '@rakun-kit/core'
import { esManagerLocalePack } from '@rakun-kit/manager-locales/es'

rakunBootstrap({
  // other options
  managerLanguages: [esManagerLocalePack],
})
```

Import a language through its explicit subpath. There is no public root export.
Currently the public locale entrypoint is `@rakun-kit/manager-locales/es`.

The complete Spanish pack includes the scheduling calendar/agenda, contextual
content and backup scheduling forms, cancellation/deletion/reactivation controls and scheduled-content
save confirmation, plus Debug → Events and execution diagnostics.
It matches manager catalog version 30, including public tenant route mappings, spaces, organizations and ceilings,
local roles and members, invitation acceptance, creation destinations and separate
ownership/authorship labels, plus the grouped permission editor and its search and
selection controls. English remains built into manager-react.

## Project labels

Use `extendManagerLanguagePack` from `@rakun-kit/core/contracts` to add
project-specific keys to a complete pack. Define the corresponding English
project messages as a partial `managerLanguages` entry. Field labels use
`field.<fieldName>`; layout slots use `layoutModule.<layoutKey>`.

Project keys stay outside the static built-in `ManagerMessageKey` union. Do not
add application-specific copy to this package.

## Adding or updating a locale

When working in the Rakun repository, add `src/<code>.ts`, type its messages as
`ManagerLocalePack['messages']`, and declare a public subpath in `package.json`.
When built-in manager copy changes, increment `MANAGER_CATALOG_VERSION`, update
every complete locale, build `manager-react` first, then build this package.

Every language subpath is an independent entry so consumers bundle only what
they import. Do not import React manager runtime code into server bootstrap.


Catalog version 27 includes ownership-transfer requests, sanitized proposal
previews, statuses, acceptance/decline/cancellation confirmations, permission
labels and the standalone transaction limitation. English and the complete Spanish
pack include all messages; no additional locale configuration is required.


Catalog version 28 adds transfer destinations, complete move/copy manifests and
confirmations explaining destination drafts, source retention, private file
copies and source publication-schedule cancellation. English and the complete
Spanish pack provide all messages.

Catalog version 29 adds the transfer list, searchable content/recipient selectors,
request and review guidance, empty states and expandable saved-data labels.

Catalog version 30 translates built-in organization permissions and system,
security and approval resource labels in the permission editor.
