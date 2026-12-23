# `@rakun-kit/react` AI usage manual

Use this package to render Rakun web modules in React without coupling module
registration to a framework. For Next.js server rendering, prefer the higher
level helpers in `@rakun-kit/next/web` and read that package manual.

## Install and create a registry

```sh
bun add @rakun-kit/core @rakun-kit/react react react-dom
```

```tsx
import { createModuleRegistry, ModuleRenderer } from '@rakun-kit/react'

const registry = createModuleRegistry({
  Hero: () => import('./modules/Hero'),
  Footer: () => import('./modules/Footer'),
})

export function Page({ modules }) {
  return <ModuleRenderer modules={modules} registry={registry} />
}
```

Registry keys must match module `_type` values. A module file exports either a
default component or a named `component`.

The built-in `StructuredData` module is handled before the registry or loader.
It renders a safely escaped `application/ld+json` script for Rakun's typed
schema forms and needs no application component. An explicit registry entry
with the same name still takes precedence when an application intentionally
overrides it. `buildStructuredData`, `serializeJsonLd`, and the component are
also exported for direct use.

For Vite, `createModuleRegistryFromGlob(import.meta.glob(...))` maps file names
to module names. Pass `getName` for nested or nonstandard layouts. When using
the client `ModuleRenderer` with Next.js, define `(name) => import(...)` inside
a client module so the function does not cross the server boundary and the
bundler can see the dynamic import.

## Editable headings

Render an `f.title()` field directly with the `Title` component. It renders
its `headingLevel` (`h1` through `h6`) with its `text` as content and accepts
standard HTML heading attributes such as `id`, `className`, and `aria-*`.

```tsx
import { Title } from '@rakun-kit/react'

<Title {...title} className="headline" id="intro" />
```

## Local manager preview updates

Bun and Next preview bridges apply eligible changes after 150 ms without another
preview API request. There are two ways to render a local change:

- Already hydrated client modules receive new props and render again using their
  existing React root. Classes, conditional content, formatted values, and lists
  are recomputed by the component. Its state and unchanged descendants are kept.
  The official adapters register these renderers automatically in preview only.
- Server-rendered modules use explicit bindings for the output the browser can
  update directly. Unknown bindings fall back to the server.

| Field or change | Local behavior |
| --- | --- |
| Text, textarea, email, direct URL | Text or attribute binding; client modules can format the value. |
| Title | Text binding; client modules also change the heading level. |
| Link title | Local for both direct and internal links when the destination is unchanged. |
| Direct link destination | Local for HTTP(S), relative, mail and phone links. |
| Select, segmented select | Client props, text, mapped classes, styles or attributes. |
| MultiSelect | Client props; scalar lists can also use a text separator. |
| Number | Client props, text, numeric attributes or an explicit CSS unit. |
| Boolean | Client conditions, visibility or supported boolean attributes. |
| Date, DateTime, Time | Client formatting or a direct serialized text/attribute value. |
| RichText | Client modules with an already loaded renderer update from structured data. No HTML is injected. |
| Simple arrays, blocks and menus | Client modules can change pure values and list structure; existing inline items support leaf updates. |
| ContentReference | An ID used directly by the client needs no preview resolution. Loading its referenced document still needs data access. |
| Existing relations, self-relations, files/media, internal link target | Changing a reference needs server resolution. Editing an internal link's label does not. |
| Iterator/template additions or reorder, Info/SEO/slug, Dynamic Data | Use the server for composition, routes, metadata or data dependencies. |
| Password, Id editor, manager-only, custom editor, output hooks | Stay on the server; do not send private or transformed values as local props. |

Local values must match the current resolved client props or bound DOM output.
If the previous value differs, any target is missing, or a dynamic dependency is
affected, the entire batch uses the server. Missing locale values use core's
language inheritance. Clearing a required value or an object/array also retains
the server validation path. Client state initialized from props follows normal
React semantics: changing an initial value does not remount the component.

For direct server text and link bindings:

```tsx
<p data-rakun-field="description" data-rakun-preview="text">{description}</p>
<Title {...title} data-rakun-field="title" />
<a href={link.href} data-rakun-field="link" data-rakun-preview="link">
  {link.title}<span aria-hidden="true"> ↗</span>
</a>
```

`Title` supplies `data-rakun-preview="title"` when given `data-rakun-field`.
A link binding keeps its child elements and updates the label's matching text
node, or its direct `href`. Internal route/document IDs are always resolved by
core. Empty or ambiguous label nodes fall back to the server.

For a server module whose select changes classes:

```tsx
<section
  className={`card card-${tone}`}
  data-rakun-field="tone"
  data-rakun-preview="class"
  data-rakun-preview-map={JSON.stringify({ blue: 'card-blue', green: 'card-green' })}
/>
```

Bindings support these render modes:

- `text`: a scalar value; optionally map option values to labels using
  `data-rakun-preview-map`. Scalar arrays require `data-rakun-preview-separator`.
- `attribute`: set `data-rakun-preview-attribute` to a supported attribute:
  `title`, `alt`, `aria-*`, non-Rakun `data-*`, `href` on anchors, `target`, `rel`,
  `role`, `lang`, `dir`, `datetime`, `width`, `height`, `hidden`, `disabled`, or
  `open`. The last three use boolean presence, rather than a string value.
- `class`: a JSON option-to-class map. Only classes from that map are changed.
- `visible`: a boolean (or mapped option) that controls `hidden`. The element
  must already exist; conditional element creation needs a client renderer.
- `style`: set `data-rakun-preview-property` to `color`, `background-color`,
  `width`, `height`, `min-width`, `max-width`, `font-size`, `gap`, `opacity`,
  `margin`, or `padding`; optionally supply `data-rakun-preview-unit="px"`.
  Values must be valid CSS for that property; CSS URLs are not patched.

Use module-relative paths such as `slides.0.tone` or `link.title`. An independent
`data-rakun-preview-field` can override the binding path without changing the
existing inspection path in `data-rakun-field`. Bind every rendered use of a
server value. Mark a field or module root `data-rakun-preview="server"` to opt
out, including in an automatically registered client module. Do not bind a field
locally when it drives additional server output. Changes to image URLs may still
request image assets; collaboration sync is also independent of preview traffic.

Save, explicit refresh and SEO analysis always retain server validation. Local
patches are ephemeral and do not change the snapshot behind the preview URL.
They do not produce persistent business events.

`@rakun-kit/react/preview` exports `createRakunPreviewPatcher`,
`registerRakunPreviewModule`, and typed patches for custom bridges. The registry
stages an immutable props update and returns a commit callback only when every
previous field matches. Register after hydration and dispose on unmount. Callers
must validate the parent's origin and source, reply with
`rakun:preview:patch-result` and its request id, and dispose the patcher before
replacing the page. Module roots expose `data-rakun-module`,
`data-rakun-entry-type`, `data-rakun-module-index`, `data-rakun-module-type`, and
`data-rakun-index`; the official adapters attach them. Ready messages advertise
`text-patches` and `value-patches` with the current `href`. Legacy hosts retain
server previews.

## Render nested modules on the server

Use `ServerModuleRenderer` inside React Server Components. Unlike
`ModuleRenderer`, it has no client boundary and awaits every module import on
the server:

```tsx
import { ServerModuleRenderer } from '@rakun-kit/react'

export default async function SectionLayout({ blocks = [] }) {
  const modules = blocks.map(({ name, value }) => ({
    ...value,
    _type: name,
  }))

  return <ServerModuleRenderer modules={modules} loadModule={(name) => import(`./${name}`)} />
}
```

The server renderer accepts either `loadModule` or the same `registry` used by
the client renderer. It also accepts `missing` and `getKey`. Use the client
`ModuleRenderer` when Suspense fallbacks or viewport lazy loading are required.

## Layouts and plugins

Use `PageLayoutRenderer` for page responses with fixed layout slots. Its
`renderContent` callback wraps only the modules at the `{ type: 'content' }`
slot. Page responses carry modules only in their required `layout`; the
standalone `modules` prop remains available when rendering a module array that
did not come from the page endpoint.

When a complete page response is passed, its top-level `literals` property is
made available automatically to `useT`; it is not part of the public page
`info` object. Custom providers can pass it through the separate `literals`
prop on `PageInfoProvider`, or as the third argument to `runWithPageInfo`.
`PageInfoProvider` serializes both values into HTML templates by default for
browser hydration. Framework adapters that transport this data themselves can
set `serialize={false}` and supply the same values when hydrating the client.

Web plugins are explicit browser/runtime facets:

```tsx
import {
  defineRakunWebPlugin,
  mergeRakunModuleRegistries,
  PageLayoutRenderer,
} from '@rakun-kit/react'

const plugin = defineRakunWebPlugin({
  id: '@acme/marketing',
  modules: { CampaignHero: () => import('./CampaignHero') },
})

const registry = mergeRakunModuleRegistries({
  modules: appModules,
  plugins: [plugin],
})
```

Plugin ids and module names must be unique. A web plugin does not register its
server content types or operations; register the corresponding core plugin in
server bootstrap separately.

## Images

`Image` / `RakunImage` builds a responsive `srcSet` from media `sizes` and
accepts a layout `sizes` attribute so the browser picks an appropriate width.
When `previewUrl` is a `data:image/...` LQIP string, it is used as the image
background with a blur while the full asset loads. The blur is removed after
the final image fires `load`. Pass `usePreview` to render the preview string/URL
as the primary `src` instead.

```tsx
import { Image } from '@rakun-kit/react'

export function HeroImage({ image }) {
  return <Image image={image} sizes="(max-width: 768px) 100vw, 50vw" />
}
```

## Videos

`Video` / `RakunVideo` renders Rakun media variants as native `<source>`
elements. WebM sources are placed before MP4, so browsers that support WebM
select it while the MP4 variant remains the fallback. Pass the populated media
object directly; public storage keys are resolved with the same
`mediaBaseUrl`/`mediaPublicPath` behavior as `Image`. When the media has a
`posterUrl`, `Video` uses it for the native `poster` attribute. An explicit
`poster` prop overrides it.

```tsx
import { Video } from '@rakun-kit/react'

export function HeroVideo({ video }) {
  return <Video video={video} controls playsInline />
}
```

Use `sources` to override `video.sources`, or `src` and `type` for a standalone
video. Private media must already contain resolved source URLs; storage keys
for private objects are never converted into public URLs.

## Public entrypoints and constraints

- `@rakun-kit/react`: registries, module/page renderers, `Image`, `Video`, the
  `JsonViewer` collapsible tree, and the `RakunLogoMark` / `RakunLogoBadge` SVG
  components. `JsonViewer` accepts theme colors and `defaultExpandedDepth`; use
  `-1` for a fully collapsed initial tree.
- `@rakun-kit/react/devtools`: the client-side `RakunDevToolbar` and its module
  metadata contract for framework adapters. Its optional `onRefresh` callback
  lets an adapter replace the default page reload with its own data refresh.
  Applications normally consume the configured toolbar through Bun or Next.
- `@rakun-kit/react/plugins`: web plugin contracts and registry composition.
- `@rakun-kit/react/translation`: React translation helpers.

Do not deep-import package internals. Preserve the exact module data supplied by
Rakun when passing props to renderers. Isolate client-only modules instead of
forcing the entire page renderer into the client bundle.
