/* eslint-disable unicorn/prefer-https -- Plain-HTTP embeds are among the hostile inputs under test. */
import assert from "node:assert/strict"
import test from "node:test"

import { domToReact } from "html-react-parser"
import { renderToStaticMarkup } from "react-dom/server"

import {
  getAllowedVideoEmbedUrl,
  parseSanitizedArticleHtml,
  VIDEO_EMBED_SANDBOX,
  // eslint-disable-next-line import/extensions -- Native node:test requires the module extension.
} from "./article-html-sanitizer.js"

const render = (html) => renderToStaticMarkup(domToReact(parseSanitizedArticleHtml(html)))

const find = (nodes, name) => {
  for (const node of nodes) {
    if (node.name === name) {
      return node
    }
    const nested = find(node.children ?? [], name)
    if (nested) {
      return nested
    }
  }
  return null
}

test("removes executable and document-level elements together with their content", () => {
  const html = [
    "<p>kept</p>",
    "<script>alert(1)</script>",
    "<style>body{display:none}</style>",
    '<base href="https://attacker.example/">',
    '<meta http-equiv="refresh" content="0;url=https://attacker.example/">',
    '<link rel="stylesheet" href="https://attacker.example/x.css">',
    '<object data="https://attacker.example/x.swf"><param name="a" value="b">fallback</object>',
    '<embed src="https://attacker.example/x.swf">',
    "<noscript><p>hidden</p></noscript>",
    "<template><p>inert</p></template>",
    '<svg><a href="javascript:alert(1)"><text>x</text></a></svg>',
    "<math><mi>x</mi></math>",
    "<title>t</title>",
  ].join("")

  const markup = render(html)

  assert.equal(markup, "<p>kept</p>")
})

test("unwraps forms and drops their controls, keeping the readable text", () => {
  const markup = render(
    '<form action="https://attacker.example/steal"><p>Text</p><input name="password"><button formaction="javascript:alert(1)">Go</button><textarea>t</textarea><select><option>o</option></select></form>',
  )

  assert.equal(markup, "<p>Text</p>")
})

test("strips every event-handler attribute regardless of case", () => {
  const markup = render(
    '<img src="https://img.example.com/a.png" onerror="alert(1)" OnLoad="alert(2)"><p onclick="x()" onMouseOver="y()">t</p><div onfocus="z()" tabindex="0" autofocus>d</div>',
  )

  assert.doesNotMatch(markup, /on[a-z]+=|tabindex|autofocus/i)
  assert.match(markup, /<img src="https:\/\/img.example.com\/a.png"\/>/)
})

test("refuses script-capable and obfuscated URL schemes", () => {
  const nodes = parseSanitizedArticleHtml(
    [
      '<a href="javascript:alert(1)">a</a>',
      '<a href="JaVaScRiPt:alert(1)">b</a>',
      '<a href="java\tscript:alert(1)">c</a>',
      '<a href=" &#x6A;avascript:alert(1)">d</a>',
      '<a href="vbscript:msgbox(1)">e</a>',
      '<a href="data:text/html,<script>alert(1)</script>">f</a>',
      '<img src="javascript:alert(1)">',
      '<img src="data:text/html;base64,PHNjcmlwdD4=">',
      '<img srcset="https://img.example.com/a.png 1x, javascript:alert(1) 2x">',
      '<video poster="javascript:alert(1)" src="javascript:alert(2)"></video>',
      '<blockquote cite="javascript:alert(1)">q</blockquote>',
    ].join(""),
  )

  const unsafe = JSON.stringify(
    nodes.map(function collect(node) {
      return { a: node.attribs, c: (node.children ?? []).map((child) => collect(child)) }
    }),
  )
  assert.doesNotMatch(unsafe, /script:|data:text/i)
})

test("never renders srcdoc or a non-video iframe", () => {
  const markup = render(
    '<iframe srcdoc="<script>alert(1)</script>"></iframe><iframe src="https://ads.example.com/frame"></iframe><iframe src="javascript:alert(1)"></iframe>',
  )

  assert.doesNotMatch(markup, /srcdoc|<iframe|javascript:/i)
  // The unknown embed survives as a link the reader can choose to open.
  assert.match(
    markup,
    /<a href="https:\/\/ads.example.com\/frame" rel="noopener noreferrer" target="_blank">/,
  )
})

test("locks down known video embeds with sandbox, referrer policy and lazy loading", () => {
  const nodes = parseSanitizedArticleHtml(
    '<iframe src="//www.youtube.com/embed/abc123" width="560" height="315" allow="autoplay; fullscreen; camera; encrypted-media" allowfullscreen srcdoc="x" sandbox="allow-top-navigation allow-forms" onload="x()"></iframe>',
  )
  const iframe = find(nodes, "iframe")

  assert.deepEqual(iframe.attribs, {
    allow: "fullscreen; encrypted-media",
    allowfullscreen: "",
    height: "315",
    loading: "lazy",
    referrerpolicy: "strict-origin-when-cross-origin",
    sandbox: VIDEO_EMBED_SANDBOX,
    src: "https://www.youtube-nocookie.com/embed/abc123",
    width: "560",
  })
  assert.equal(VIDEO_EMBED_SANDBOX, "allow-scripts allow-same-origin allow-presentation")
  assert.match(render('<iframe src="https://player.vimeo.com/video/1"></iframe>'), /sandbox=/)
})

test("accepts only HTTPS embeds from known video hosts", () => {
  assert.equal(
    getAllowedVideoEmbedUrl("https://www.youtube-nocookie.com/embed/x"),
    "https://www.youtube-nocookie.com/embed/x",
  )
  assert.equal(getAllowedVideoEmbedUrl("http://www.youtube.com/embed/x"), null)
  assert.equal(getAllowedVideoEmbedUrl("https://www.youtube.com.attacker.example/embed/x"), null)
  assert.equal(getAllowedVideoEmbedUrl("https://user:pass@player.vimeo.com/video/1"), null)
  assert.equal(getAllowedVideoEmbedUrl("not a url"), null)
})

test("filters inline styles that load resources, overlay the app or use CSS escapes", () => {
  const nodes = parseSanitizedArticleHtml(
    [
      '<p id="a" style="text-align:center">a</p>',
      '<p id="b" style="background:url(https://tracker.example/p.gif)">b</p>',
      '<p id="c" style="position:fixed;inset:0;z-index:9999">c</p>',
      String.raw`<p id="d" style="background:u\72l(https://tracker.example/p.gif)">d</p>`,
    ].join(""),
  )
  const styles = Object.fromEntries(
    nodes.map(({ attribs, children: [text] }) => [text.data, attribs.style]),
  )

  assert.deepEqual(styles, { a: "text-align:center", b: undefined, c: undefined, d: undefined })
})

test("keeps what the technical reader needs", () => {
  const html = [
    '<h2 id="intro" class="title">Intro</h2>',
    '<p>See<sup id="fnref:1"><a href="#fn:1" class="footnote-ref" rel="footnote">1</a></sup>.</p>',
    '<pre data-lang="js"><code class="language-js">const a = 1 &lt; 2</code></pre>',
    '<table><thead><tr><th scope="col">k</th></tr></thead><tbody><tr><td colspan="2">v</td></tr></tbody></table>',
    '<figure><img src="https://img.example.com/a.png" alt="A" width="10" loading="lazy" srcset="https://img.example.com/a2.png 2x"><figcaption>Cap</figcaption></figure>',
    '<img src="data:image/png;base64,iVBORw0KGgo=" alt="inline">',
    '<video controls poster="https://img.example.com/p.jpg"><source src="https://cdn.example.com/v.mp4" type="video/mp4"></video>',
    '<audio controls src="https://cdn.example.com/a.mp3"></audio>',
    '<div class="footnotes"><ol><li id="fn:1"><p>Note <a href="#fnref:1" class="reversefootnote">back</a></p></li></ol></div>',
    '<p><a href="https://docs.example.com/page">external</a> <a href="mailto:team@example.com">mail</a></p>',
    "<details open><summary>More</summary><p>Hidden</p></details>",
    '<p hidden data-article-image-instance="spoof">Author-hidden</p>',
    '<blockquote cite="https://docs.example.com/q"><p>Quote</p></blockquote>',
  ].join("")

  const markup = render(html)

  for (const expected of [
    '<h2 id="feed-anchor-intro">Intro</h2>',
    '<a href="#feed-anchor-fn:1" class="footnote-ref" rel="footnote">1</a>',
    '<div class="footnotes">',
    '<pre data-lang="js"><code class="language-js">const a = 1 &lt; 2</code></pre>',
    '<th scope="col">k</th>',
    '<td colSpan="2">v</td>',
    'srcSet="https://img.example.com/a2.png 2x"',
    "<figcaption>Cap</figcaption>",
    'src="data:image/png;base64,iVBORw0KGgo="',
    '<source src="https://cdn.example.com/v.mp4" type="video/mp4"/>',
    '<audio controls="" src="https://cdn.example.com/a.mp3"></audio>',
    '<li id="feed-anchor-fn:1">',
    '<a href="https://docs.example.com/page" rel="noopener noreferrer" target="_blank">external</a>',
    '<details open=""><summary>More</summary><p>Hidden</p></details>',
    '<blockquote cite="https://docs.example.com/q">',
    '<p hidden="">Author-hidden</p>',
  ]) {
    assert.ok(markup.includes(expected), `missing ${expected} in ${markup}`)
  }
  // Fragment links stay in the page.
  assert.doesNotMatch(markup, /href="#feed-anchor-fn:1"[^>]*target=/)
})

test("drops feed class names, keeping only footnote hooks and code language markers", () => {
  const markup = render(
    [
      '<p class="nf-glass-bar skip-link article-body">a</p>',
      '<div class="footnotes footnote-ref-x nf-glass-bar">b</div>',
      '<code class="language-js nf-glass-bar">c</code>',
      '<pre class="hljs no-highlight">d</pre>',
      '<span class="language-js">s</span>',
    ].join(""),
  )

  assert.equal(
    markup,
    '<p>a</p><div class="footnotes">b</div><code class="language-js">c</code><pre class="no-highlight">d</pre><span>s</span>',
  )
})

test("prefixes feed ids and fragment references so they cannot target app elements", () => {
  const markup = render(
    [
      '<h2 id="skip-link">Top</h2>',
      '<p><a href="#skip-link">jump</a><a href="#">top</a><a name="root" href="https://example.com/">n</a></p>',
      '<span id="root" aria-labelledby="skip-link root">x</span>',
      '<table><tr><th id="h1">h</th></tr><tr><td headers="h1 other">v</td></tr></table>',
    ].join(""),
  )

  assert.match(markup, /<h2 id="feed-anchor-skip-link">Top<\/h2>/)
  assert.match(markup, /<a href="#feed-anchor-skip-link">jump<\/a>/)
  assert.match(markup, /<a href="#">top<\/a>/)
  assert.match(markup, /<a name="feed-anchor-root"/)
  assert.match(
    markup,
    /<span id="feed-anchor-root" aria-labelledby="feed-anchor-skip-link feed-anchor-root">x<\/span>/,
  )
  assert.match(markup, /<td headers="feed-anchor-h1 feed-anchor-other">v<\/td>/)
  assert.doesNotMatch(markup, / id="(?:skip-link|root|h1)"/)
})

test("removes inline styles that hide content or stack it above the app", () => {
  const nodes = parseSanitizedArticleHtml(
    [
      '<p style="z-index:2147483647">a</p>',
      '<p style="opacity:0">b</p>',
      '<p style="opacity: 0.0;">c</p>',
      '<p style="margin-left:-9999px">d</p>',
      '<p style="text-indent:-9999px">e</p>',
      '<p style="margin:0 -4px">f</p>',
      '<p style="opacity:0.5">g</p>',
    ].join(""),
  )
  const styles = Object.fromEntries(
    nodes.map(({ attribs, children: [text] }) => [text.data, attribs.style]),
  )

  assert.deepEqual(styles, {
    a: undefined,
    b: undefined,
    c: undefined,
    d: undefined,
    e: undefined,
    f: "margin:0 -4px",
    g: "opacity:0.5",
  })
})

test("rejects any opacity below 0.1, in number, .001, percentage and function notation", () => {
  const rejected = [
    '<p style="opacity:0">a</p>',
    '<p style="opacity: 0.0;">b</p>',
    '<p style="opacity:.0">c</p>',
    '<p style="opacity:.001">d</p>',
    '<p style="opacity:0.05">e</p>',
    '<p style="opacity:0.0999">f</p>',
    '<p style="opacity:-0.5">g</p>',
    '<p style="opacity:1e-2">h</p>',
    '<p style="opacity:5%">i</p>',
    '<p style="opacity:9.9%">j</p>',
    '<p style="opacity: 0.05 !important">k</p>',
    '<p style="OPACITY:.05">l</p>',
    '<p style="color:red;opacity:.001">m</p>',
    '<p style="opacity:calc(0.05)">n</p>',
    '<p style="opacity:var(--o)">o</p>',
    '<p style="opacity/**/:0.01">A</p>',
    '<p style="filter:opacity(1%)">B</p>',
    '<p style="opacity:sin(0.5turn)">C</p>',
    '<p style="fill-opacity:0">D</p>',
    '<p style="filter: blur(0) opacity( .05 )">E</p>',
    '<p style="color:/* x */red">F</p>',
  ]
  const kept = [
    '<p style="opacity:0.1">p</p>',
    '<p style="opacity:.1">q</p>',
    '<p style="opacity:0.5">r</p>',
    '<p style="opacity:1">s</p>',
    '<p style="opacity:1e-1">t</p>',
    '<p style="opacity:10%">u</p>',
    '<p style="opacity:50%">v</p>',
    '<p style="opacity:100%">w</p>',
    '<p style="opacity:inherit">x</p>',
    '<p style="color:red;opacity:0.75">y</p>',
    '<p style="transition:opacity .2s">z</p>',
    '<p style="filter:opacity(50%)">G</p>',
    '<p style="will-change:opacity">H</p>',
  ]
  const nodes = parseSanitizedArticleHtml([...rejected, ...kept].join(""))
  const styles = Object.fromEntries(
    nodes.map(({ attribs, children: [text] }) => [text.data, attribs.style]),
  )

  for (const id of "abcdefghijklmnoABCDEF") {
    assert.equal(styles[id], undefined, `style dropped for <p> ${id}`)
  }
  assert.equal(styles.p, "opacity:0.1")
  assert.equal(styles.q, "opacity:.1")
  assert.equal(styles.r, "opacity:0.5")
  assert.equal(styles.s, "opacity:1")
  assert.equal(styles.t, "opacity:1e-1")
  assert.equal(styles.u, "opacity:10%")
  assert.equal(styles.v, "opacity:50%")
  assert.equal(styles.w, "opacity:100%")
  assert.equal(styles.x, "opacity:inherit")
  assert.equal(styles.y, "color:red;opacity:0.75")
  assert.equal(styles.z, "transition:opacity .2s")
  assert.equal(styles.G, "filter:opacity(50%)")
  assert.equal(styles.H, "will-change:opacity")
})

test("unwraps unknown and legacy elements but keeps their content", () => {
  assert.equal(
    render(
      '<html><body><center><font color="red">Hello</font></center><x-widget>w</x-widget></body></html>',
    ),
    "Hellow",
  )
})

test("keeps sibling links consistent for the reader's node handlers", () => {
  const nodes = parseSanitizedArticleHtml("<p>a</p><script>x</script><!-- c --><p>b</p>")

  assert.equal(nodes.length, 2)
  assert.equal(nodes[0].next, nodes[1])
  assert.equal(nodes[1].prev, nodes[0])
  assert.equal(nodes[0].parent, null)
})

test("returns nothing for empty or non-string input", () => {
  assert.deepEqual(parseSanitizedArticleHtml(""), [])
  assert.deepEqual(parseSanitizedArticleHtml(null), [])
})

test("keeps privacy-enhanced YouTube and Vimeo and rewrites standard YouTube embeds", () => {
  const youtube = "https://www.youtube-nocookie.com/embed/a-b_1?start=3&end=8"
  for (const src of [
    youtube,
    youtube.replace("www.youtube-nocookie.com", "youtube.com"),
    "https://player.vimeo.com/video/1",
  ]) {
    const iframe = find(parseSanitizedArticleHtml(`<iframe src="${src}"></iframe>`), "iframe")
    assert.equal(iframe.attribs.src, src.replace("://youtube.com/", "://www.youtube-nocookie.com/"))
  }
})

test("links rejected HTTPS players and drops insecure embeds", () => {
  const src = "https://player.twitch.tv/?channel=example"
  const markup = render(`<iframe src="${src}"></iframe>`)
  assert.doesNotMatch(markup, /<iframe/)
  assert.ok(markup.includes(`href="${src}"`))
  assert.ok(markup.includes(">Open video</a>"))
  assert.equal(render('<iframe src="http://player.twitch.tv/"></iframe>'), "")
})
