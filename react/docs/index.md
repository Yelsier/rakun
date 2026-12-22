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
