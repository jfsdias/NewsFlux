import { createBrowserRouter } from "react-router"

const lazyRoute = (loadRoute) => async () => {
  const { default: Component, ...routeModule } = await loadRoute()
  return { Component, ...routeModule }
}

const loadAuthenticatedRoute = async () => {
  const [{ default: Component }, { default: ErrorBoundary }] = await Promise.all([
    import("./pages/AuthenticatedApp"),
    import("./pages/ErrorPage"),
  ])
  return { Component, ErrorBoundary }
}

const pageRoutes = {
  all: "all",
  today: "today",
  "catch-up": "morning",
  starred: "starred",
  history: "history",
  "category/:id": "category",
  "feed/:id": "feed",
}

const loadContentPage = (pageKey) => async () => {
  const { default: contentPageComponents } = await import("./pages/ContentPages")
  return { Component: contentPageComponents[pageKey] }
}

const routes = Object.entries(pageRoutes).flatMap(([path, pageKey]) => [
  { path: `/${path}`, lazy: loadContentPage(pageKey) },
  { path: `/${path}/entry/:entryId`, lazy: loadContentPage(pageKey) },
])

const router = createBrowserRouter(
  [
    // Catch up's first address: old links and bookmarks still arrive.
    { path: "/morning", lazy: lazyRoute(() => import("./pages/CatchUpRedirect")) },
    { path: "/morning/*", lazy: lazyRoute(() => import("./pages/CatchUpRedirect")) },
    { path: "/login", lazy: lazyRoute(() => import("./pages/Login")) },
    {
      lazy: lazyRoute(() => import("./pages/RouterProtect")),
      children: [
        {
          path: "/",
          lazy: loadAuthenticatedRoute,
          children: [
            ...routes,
            { path: "sources", lazy: lazyRoute(() => import("./pages/Sources")) },
            { path: "discover", lazy: lazyRoute(() => import("./pages/Discover")) },
            { path: "highlights", lazy: lazyRoute(() => import("./pages/Highlights")) },
            { path: "subscribe", lazy: lazyRoute(() => import("./pages/SubscribeRedirect")) },
            { path: "settings", lazy: lazyRoute(() => import("./pages/SettingsRedirect")) },
            { path: "*", lazy: lazyRoute(() => import("./pages/ErrorPage")) },
            {
              path: "/",
              lazy: lazyRoute(() => import("./pages/Home")),
              children: [{ index: true }, { path: "entry/:entryId" }],
            },
          ],
        },
      ],
    },
  ],
  {
    basename: import.meta.env.BASE_URL,
  },
)

export default router
