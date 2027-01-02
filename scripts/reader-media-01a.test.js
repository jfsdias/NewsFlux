import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const readSource = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")

test("near-viewport gating defers the existing Plyr lazy module until activation", () => {
  const lazyPlayer = readSource("src/components/ui/LazyPlyrPlayer.jsx")

  assert.match(lazyPlayer, /observeNearViewport\(\s*containerRef\.current/)
  assert.match(lazyPlayer, /const loadPlayer = \(\) => import\("\.\/PlyrPlayer"\)/)
  assert.match(lazyPlayer, /useState\(false\)/)
  // Nothing is asked for while the third argument is false.
  assert.match(lazyPlayer, /useOptionalReaderModule\("player", loadPlayer, isActivated\)/)
  assert.match(lazyPlayer, /\{Player \? \(/)
  assert.match(lazyPlayer, /<Player \{\.\.\.props\} \/>/)
  assert.match(lazyPlayer, /\) : \(\s*placeholder\s*\)\}/)
})

test("browser report exposes unambiguous deferred-init and lifecycle counts", () => {
  const harness = readSource("scripts/tests/reader-media-01a.jsx")

  assert.match(harness, /farMediaDeferred/)
  assert.match(harness, /playerCountAfterNearScroll/)
  assert.match(harness, /playerCountAfterActivation/)
  assert.match(harness, /playerCleanupCount/)
})

test("video geometry harness uses real local metadata and checks geometry sensitivity", () => {
  const harness = readSource("scripts/tests/reader-media-01a.jsx")

  assert.match(harness, /const width = 600\s+const height = 300/)
  assert.match(harness, /canvas\.captureStream\(30\)/)
  assert.match(harness, /new MediaRecorder\(stream, \{ mimeType \}\)/)
  assert.match(harness, /videoWidth: event\.target\.videoWidth/)
  assert.match(harness, /videoHeight: event\.target\.videoHeight/)
  assert.match(harness, /near-video loadedmetadata/)
  assert.match(harness, /INTENTIONAL_GEOMETRY_MISMATCH_PX = VIDEO_GEOMETRY_TOLERANCE_PX \+ 2/)
  assert.match(
    harness,
    /nearFrameElement\.style\.height = `\$\{intentionallyMismatchedFrameHeight\}px`/,
  )
  assert.match(harness, /geometryAssertionSensitivityPass/)
  assert.doesNotMatch(harness, /stubMediaSourceAssignments/)
})

test("Plyr audio harness uses a valid local WAV fixture", () => {
  const harness = readSource("scripts/tests/reader-media-01a.jsx")

  assert.match(harness, /const createAudioFixture = \(\) =>/)
  assert.match(harness, /audio\/wav/)
  assert.match(harness, /audioFixture\.src/)
  assert.match(harness, /audioFixture\.revoke\(\)/)
  assert.doesNotMatch(harness, /data:audio\/mpeg;base64,AAAA/)
})

// Inline audio is the browser's own player, never Plyr; it is only watched, to say when it fails.
const assertInlineAudioIsNative = (htmlOptions) => {
  const contentAudio = readSource("src/components/ui/ContentAudio.jsx")

  assert.match(htmlOptions, /case "audio":\s*\{\s*return <ContentAudio node=\{node\} \/>/)
  assert.match(
    contentAudio,
    /<audio key=\{attempt\} \{\.\.\.attributesToProps\(node\.attribs, "audio"\)\}/,
  )
  assert.doesNotMatch(contentAudio, /Plyr/)
}

test("inline video and enclosure media retain their existing Plyr routes", () => {
  const article = readSource("src/components/Article/ArticleDetail.jsx")
  const htmlOptions = readSource("src/components/Article/ArticleHtmlOptions.jsx")
  const enclosure = readSource("src/components/Article/EnclosurePlayer.jsx")

  assert.match(htmlOptions, /case "video":\s*\{\s*return handleVideo\(node\)/)
  assert.match(htmlOptions, /<PlyrPlayer poster=\{thumbnailUrl\} src=\{playlistUrl\} \/>/)
  assert.match(article, /<EnclosurePlayer[\s\S]*?enclosure=\{primaryMedia\}/)
  assert.match(enclosure, /import PlyrPlayer from "@\/components\/ui\/LazyPlyrPlayer"/)
  assertInlineAudioIsNative(htmlOptions)
})

test("HLS.js and Safari native-HLS fallback remain present and unchanged in behavior", () => {
  const player = readSource("src/components/ui/PlyrPlayer.jsx")

  assert.match(
    player,
    /importWhileMounted\(\s*\(\) => loadOptionalReaderModule\("hls", \(\) => import\("hls\.js"\)\),\s*isCancelled,?\s*\)/,
  )
  assert.match(player, /if \(!Hls\.isSupported\(\)\)/)
  assert.match(player, /mediaElement\.canPlayType\("application\/vnd\.apple\.mpegurl"\)/)
  assert.match(player, /const hls = new Hls\(\)/)
  assert.match(player, /hls\.loadSource\(src\)/)
  assert.match(player, /hls\.attachMedia\(mediaElement\)/)
})

// The app carries the drawings of the player's buttons, so that Plyr does not ask its site for them.
test("the player's icons are the ones of the installed Plyr, and nothing comes from its site", () => {
  const player = readSource("src/components/ui/PlyrPlayer.jsx")

  assert.equal(
    readSource("src/components/ui/player-icons.svg"),
    readSource("node_modules/plyr/dist/plyr.svg"),
    "after an update of plyr, copy node_modules/plyr/dist/plyr.svg over player-icons.svg",
  )
  assert.match(player, /loadSprite: false/)
  assert.match(player, /iconUrl: ""/)
  assert.match(player, /blankVideo: ""/)
})

test("inline audio stays native and iframes reach the reader only through the sanitizer", () => {
  const article = readSource("src/components/Article/ArticleDetail.jsx")
  const htmlOptions = readSource("src/components/Article/ArticleHtmlOptions.jsx")
  const sanitizer = readSource("src/utils/article-html-sanitizer.js")

  assert.match(
    article,
    /domToReact\(parseSanitizedArticleHtml\(renderableContentHtml\), htmlParserOptions\)/,
  )
  assert.match(sanitizer, /loading: "lazy"/)
  assertInlineAudioIsNative(htmlOptions)
})
