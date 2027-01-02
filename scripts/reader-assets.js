const FEATURES = {
  player: /\/src\/components\/ui\/PlyrPlayer\.jsx$/,
  plyr: /\/node_modules\/plyr\//,
  hls: /\/node_modules\/hls\.js\//,
  highlight: /\/src\/components\/Article\/HighlightedCode\.jsx$/,
  detect: /\/src\/utils\/code-language-detection\.js$/,
}

// A background install keeps assets shared with any regular entry or lazy route. Follow only
// static imports from each entry, since optional features have their own dynamic entry points.
export const findOptionalReaderAssets = (bundle) => {
  const chunks = Object.values(bundle).filter(({ type }) => type === "chunk")
  const roots = Object.fromEntries(
    Object.entries(FEATURES).map(([feature, pattern]) => [
      feature,
      chunks.filter(
        ({ isDynamicEntry, facadeModuleId }) =>
          isDynamicEntry && pattern.test(facadeModuleId ?? ""),
      ),
    ]),
  )
  const optionalRoots = new Set(Object.values(roots).flat())
  const filesFrom = (entries) => {
    const files = new Set()
    const visit = (chunk) => {
      if (!chunk || files.has(chunk.fileName)) {
        return
      }
      files.add(chunk.fileName)
      for (const css of chunk.viteMetadata?.importedCss ?? []) {
        files.add(css)
      }
      for (const file of chunk.imports) {
        visit(bundle[file])
      }
    }
    for (const chunk of entries) {
      visit(chunk)
    }
    return files
  }

  const required = filesFrom(
    chunks.filter((chunk) => chunk.isEntry || (chunk.isDynamicEntry && !optionalRoots.has(chunk))),
  )
  return Object.fromEntries(
    Object.entries(roots).map(([feature, entries]) => [
      feature,
      [...filesFrom(entries)].filter((file) => !required.has(file)).toSorted(),
    ]),
  )
}

export const createReaderAssetPolicy = () => {
  let deferred = new Set()
  return {
    plugin: {
      name: "newsflux-reader-assets",
      enforce: "post",
      generateBundle(_options, bundle) {
        const features = findOptionalReaderAssets(bundle)
        deferred = new Set(Object.values(features).flat())
        // eslint-disable-next-line unicorn/no-this-outside-of-class
        this.emitFile({
          type: "asset",
          fileName: "reader-assets.json",
          source: JSON.stringify(features),
        })
      },
    },
    filter: (entries) => ({
      manifest: entries.filter(({ url }) => !deferred.has(url)),
    }),
  }
}
