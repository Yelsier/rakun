# Visual page editor

Implemented from the three-column page editor proposal, 13 December 2026.

- Ordered structure tree combines page modules, shared template entries and route
  layout slots. Each row keeps its source label and stable instance identity.
- Desktop 1440px and mobile 390px previews fit the center canvas using a CSS
  transform; iframe height compensates for scale and scrolling stays inside it.
- Permanent per-module React portals retain field state, validation refs and
  collaboration contexts while one selected subtree is visible in the inspector.
- Info/SEO and Variants/History reuse existing screens. Layout document editing
  reuses existing collaboration operations with an isolated field root per ID.
- The bridge focus message is additive and optional for custom preview hosts.
  Module positions are scoped to Content/Template origins rather than mixed-tree
  positions, preserving instance selection when shared entries are interleaved.
- Selection/reordering tests cover duplicate references, shared aliases, hidden
  conditionals, removal and subtree fallback. Validation evidence and remaining
  fixture limitations are recorded in IMPLEMENTATION.md.

Save semantics, persisted module composition, existing API error/mutation event
logging and host preview configuration remain unchanged. No migration is needed.
