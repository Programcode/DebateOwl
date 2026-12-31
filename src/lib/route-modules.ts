import type { ComponentType } from "react";
import { loadAllAppLanguages } from "@/i18n";
import { LOCALIZED_PATHS } from "@/lib/seo/localized-routes";
import { loadChunk, namedChunk } from "@/lib/lazy-chunk";

export type RouteLoader<T> = (() => Promise<T>) & {
  /** The module once it has loaded, so a page can render without suspending. */
  loaded: () => T | undefined;
};

function cacheLoader<T>(loader: () => Promise<T>): RouteLoader<T> {
  let pending: Promise<T> | undefined;
  let loaded: T | undefined;

  const load = () => {
    if (pending) return pending;

    pending = loadChunk(loader).then((module) => {
      loaded = module;
      return module;
    }, (error) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
  return Object.assign(load, { loaded: () => loaded });
}

const landingLoader = cacheLoader(() => import("@/pages/LandingPage"));

export const routeLoaders = {
  "/": landingLoader,
  "/terms": cacheLoader(() => import("@/pages/TermsPage")),
  "/privacy": cacheLoader(() => import("@/pages/PrivacyPage")),
  "/about": cacheLoader(() => import("@/pages/AboutPage")),
  "/contact": cacheLoader(() => import("@/pages/ContactPage")),
  "/press": cacheLoader(() => import("@/pages/PressPage")),
  "/ai-debate": cacheLoader(() => import("@/pages/AiDebatePage")),
  "/ai-debate/round/:slug": cacheLoader(() => import("@/pages/PublishedRoundPage")),
  "/motion": cacheLoader(() => import("@/pages/DailyMotionArchivePage")),
  "/motion/:number": cacheLoader(() => import("@/pages/DailyMotionPage")),
  "/login": cacheLoader(() => import("@/pages/LoginPage")),
  "/auth/callback": cacheLoader(() => import("@/pages/AuthCallbackPage")),
  "/share/:code": cacheLoader(() => import("@/pages/SharedPage")),
  "/app": cacheLoader(() => import("@/pages/HomePage")),
  "/app/debate": cacheLoader(() => import("@/pages/CurrentDebatePage")),
  "/app/workspaces": cacheLoader(() => import("@/pages/WorkspacesPage")),
  "/app/workspaces/invite": cacheLoader(() => import("@/pages/WorkspaceInvitePage")),
  "/app/workspaces/:workspaceId": cacheLoader(() => import("@/pages/WorkspacePage")),
  "/app/generate": cacheLoader(() => import("@/pages/GeneratePage")),
  "/app/attack": cacheLoader(() => import("@/pages/AttackPage")),
  "/app/brainstorm": cacheLoader(() => import("@/pages/BrainstormPage")),
  "/app/factoids": cacheLoader(() => import("@/pages/FactoidsPage")),
  "/app/ask": cacheLoader(() => import("@/pages/AskPage")),
  "/app/crossfire": cacheLoader(() => import("@/pages/CrossfirePage")),
  "/app/history": cacheLoader(() => import("@/pages/HistoryPage")),
  "/app/library": cacheLoader(() => import("@/pages/LibraryPage")),
  "/app/timer": cacheLoader(() => import("@/pages/TimerPage")),
  "/app/sparring": cacheLoader(() => import("@/pages/SparringPage")),
  // Charts saved before nodes kept their text keys hold starter text in the
  // language they were made in; recognising it needs every catalog.
  "/app/flowchart": cacheLoader(() => Promise.all([import("@/pages/FlowchartPage"), loadAllAppLanguages()]).then(([page]) => page)),
  "/app/settings": cacheLoader(() => import("@/pages/SettingsPage")),
  "/app/admin": cacheLoader(() => import("@/pages/AdminPage")),
  "/tools": cacheLoader(() => import("@/pages/tools/ToolsHubPage")),
  "/tools/debate-timer": cacheLoader(() => import("@/pages/tools/DebateTimerToolPage")),
  "/tools/debate-motion-generator": cacheLoader(() => import("@/pages/tools/MotionGeneratorToolPage")),
  "/tools/debate-flow-sheet": cacheLoader(() => import("@/pages/tools/FlowSheetToolPage")),
  "/tools/speech-time-calculator": cacheLoader(() => import("@/pages/tools/SpeechTimeCalculatorToolPage")),
  "*": cacheLoader(() => import("@/pages/NotFound")),
} as const;

type PageModule = { default: ComponentType };

// Each language's translated tool pages share one chunk.
const translatedToolPages = {
  hu: cacheLoader(() => import("@/pages/tools/localized/hu")),
  es: cacheLoader(() => import("@/pages/tools/localized/es")),
};

/**
 * Loaders for the Hungarian and Spanish addresses in src/config/localized-routes.json:
 * /hu and /es are the landing page itself, the rest pick their page from the language's chunk.
 */
export const localizedRouteLoaders: Record<string, RouteLoader<PageModule>> = Object.fromEntries(
  LOCALIZED_PATHS.map(({ path, route, language }) => [
    path,
    route === "/"
      ? landingLoader
      : cacheLoader(() => translatedToolPages[language]().then((module): PageModule => ({ default: module.TOOL_PAGES[route] }))),
  ]),
);

/** The signed-in header and navigation around every /app page. */
export const appLayoutLoader = cacheLoader(() => namedChunk(() => import("@/components/layout/AppLayout"), "AppLayout"));

type RoutePath = keyof typeof routeLoaders;

function isRoutePath(pathname: string): pathname is RoutePath {
  return Object.prototype.hasOwnProperty.call(routeLoaders, pathname);
}

export function preloadRoute(pathname: string): Promise<unknown> | undefined {
  if (isRoutePath(pathname)) return routeLoaders[pathname]();
  if (/^\/ai-debate\/round\/[^/]+$/.test(pathname)) return routeLoaders["/ai-debate/round/:slug"]();
  // Each Daily Motion is prerendered; its page replaces the HTML only once loaded.
  if (/^\/motion\/\d+$/.test(pathname)) return routeLoaders["/motion/:number"]();
  return localizedRouteLoaders[pathname]?.();
}

/**
 * Starts fetching the page being opened (and the signed-in layout under /app)
 * while the entry is still starting up, instead of when React first reaches it.
 */
export function preloadStartupRoute(pathname: string): Promise<unknown> | undefined {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (normalized === "/app" || normalized.startsWith("/app/")) void appLayoutLoader().catch((): void => undefined);
  const page = preloadRoute(normalized);
  // A failed load is reported by the route's own lazy load when it renders.
  page?.catch((): void => undefined);
  return page;
}
