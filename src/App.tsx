// src/App.tsx
import { Owl } from "@/components/brand/Owl";
import { buttonVariants } from "@/components/ui/button";
import { Component, Suspense, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ErrorInfo, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/query-client";
import { BrowserRouter, Navigate, Routes, Route, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { AuthProvider, useAuth } from "@/lib/supabase/AuthProvider";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { AccountQueryCache } from "@/components/auth/AccountQueryCache";
import { ThemeProvider } from "@/components/ThemeProvider";
import { useSessionStorageSync } from "@/hooks/use-session-storage-sync";
import { hasCompletedOnboarding, useOnboardingStore } from "@/hooks/use-onboarding";
import { OfflineIndicator } from "@/components/OfflineIndicator";
import { StagingBanner } from "@/components/StagingBanner";
import { captureException, captureProductEvent, toTelemetrySafeError } from "@/lib/observability";
import { captureSignupCompleted, captureTrialStarted, rememberActivationAccount } from "@/lib/activation-events";
import { useSubscription } from "@/hooks/use-subscription";
import { lazyChunk, namedChunk } from "@/lib/lazy-chunk";
import { appLayoutLoader, localizedRouteLoaders, preloadStartupRoute, routeLoaders, type RouteLoader } from "@/lib/route-modules";
import site from "@/config/site.json";
import type { PrerenderedRoute } from "@/lib/seo/pages";
import { PageLabelProvider, usePrivateRouteHead } from "@/lib/seo/use-page-head";
import { RouteSkeleton, type RouteSkeletonVariant } from "@/components/loading/RouteSkeleton";
import { MAIN_CONTENT_ID } from "@/components/layout/SkipLink";
import { focusLandmark } from "@/components/layout/focus-landmark";
import { useTranslation } from "react-i18next";
import { COLLABORATION_URL } from "@/lib/workspace/collaboration-config";
import { AUTH_CALLBACK_PATH } from "@/lib/auth-callback";
import { chooseUrlLanguage, searchWithoutLanguage } from "@/lib/url-language";
import { LOCALIZED_PATHS } from "@/lib/seo/localized-routes";
import { LocalizedRoute } from "@/components/LocalizedRoute";

/**
 * A code-split module: at once when it is already loaded, otherwise once it arrives. Pages use this
 * instead of React.lazy, because React keeps a Suspense fallback on screen for up to 500 ms, however
 * soon the code is there. A failed load throws to the route's error boundary, as React.lazy does.
 */
function useLoaded<T>(loader: RouteLoader<T>): T | undefined {
  const [module, setModule] = useState(() => loader.loaded());
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  useLayoutEffect(() => {
    if (!module) loader().then((loaded) => setModule(() => loaded), (error: unknown) => setFailure({ error }));
  }, [loader, module]);
  if (failure) throw failure.error;
  return module;
}

/**
 * A page, with its skeleton until its code is there. mountApp loads a prerendered page's module
 * before the first render, so React replaces the prerendered HTML with the same page at once.
 */
function routePage(loader: RouteLoader<{ default: ComponentType }>) {
  return function RoutePage() {
    const { pathname } = useLocation();
    const Page = useLoaded(loader)?.default;
    if (!Page) return <PendingRoute />;
    // App pages rise in once as they open. Public pages keep their own reveals and fixed bars.
    return pathname.startsWith('/app') ? <div className="page-enter"><Page /></div> : <Page />;
  };
}

function prerenderedPage(route: PrerenderedRoute) {
  return routePage(routeLoaders[route]);
}

// Lazy load all pages for code splitting
const LandingPage = prerenderedPage("/");
const TermsPage = prerenderedPage("/terms");
const PrivacyPage = prerenderedPage("/privacy");
const AboutPage = prerenderedPage("/about");
const ContactPage = prerenderedPage("/contact");
const PressPage = prerenderedPage("/press");
const AiDebatePage = prerenderedPage("/ai-debate");
const DailyMotionArchivePage = prerenderedPage("/motion");
const DailyMotionPage = routePage(routeLoaders["/motion/:number"]);
// The Hungarian and Spanish addresses in src/config/localized-routes.json.
const LOCALIZED_PAGES = LOCALIZED_PATHS.map((entry) => ({ ...entry, Page: routePage(localizedRouteLoaders[entry.path]) }));
const HomePage = routePage(routeLoaders["/app"]);
const CurrentDebatePage = routePage(routeLoaders["/app/debate"]);
const WorkspacesPage = routePage(routeLoaders["/app/workspaces"]);
const WorkspaceInvitePage = routePage(routeLoaders["/app/workspaces/invite"]);
const WorkspacePage = routePage(routeLoaders["/app/workspaces/:workspaceId"]);
const GeneratePage = routePage(routeLoaders["/app/generate"]);
const AttackPage = routePage(routeLoaders["/app/attack"]);
const BrainstormPage = routePage(routeLoaders["/app/brainstorm"]);
const FactoidsPage = routePage(routeLoaders["/app/factoids"]);
const AskPage = routePage(routeLoaders["/app/ask"]);
const CrossfirePage = routePage(routeLoaders["/app/crossfire"]);
const SettingsPage = routePage(routeLoaders["/app/settings"]);
const HistoryPage = routePage(routeLoaders["/app/history"]);
const LibraryPage = routePage(routeLoaders["/app/library"]);
const TimerPage = routePage(routeLoaders["/app/timer"]);
const SparringPage = routePage(routeLoaders["/app/sparring"]);
const AdminPage = routePage(routeLoaders["/app/admin"]);
const SharedPage = routePage(routeLoaders["/share/:code"]);
const FlowchartPage = routePage(routeLoaders["/app/flowchart"]);
const LoginPage = lazyChunk(routeLoaders["/login"]);
const AuthCallbackPage = lazyChunk(routeLoaders["/auth/callback"]);
const NotFound = prerenderedPage("*");
const ToolsHubPage = prerenderedPage("/tools");
const DebateTimerToolPage = prerenderedPage("/tools/debate-timer");
const MotionGeneratorToolPage = prerenderedPage("/tools/debate-motion-generator");
const FlowSheetToolPage = prerenderedPage("/tools/debate-flow-sheet");
const SpeechTimeCalculatorToolPage = prerenderedPage("/tools/speech-time-calculator");
// Public pages never load the signed-in header, navigation and debate dialogs.
// Arriving from sign-in, the page being opened loads alongside the layout
// instead of after it.
const layoutWithPageLoader: typeof appLayoutLoader = Object.assign(() => {
  void preloadStartupRoute(window.location.pathname);
  return appLayoutLoader();
}, { loaded: appLayoutLoader.loaded });
function AppLayout() {
  const Layout = useLoaded(layoutWithPageLoader)?.default;
  return Layout ? <Layout /> : <PendingAppRoute />;
}
const OnboardingTour = lazyChunk(() => namedChunk(() => import("@/components/features/onboarding/OnboardingTour"), "OnboardingTour"));

// TanStack Query refetches after an `offline` then `online` pair, but a page
// opened offline never sees `offline`. Retry whatever failed once the
// connection returns, such as Settings' admin-role check.
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    void queryClient.refetchQueries({ type: "active", predicate: (query) => query.state.status === "error" });
  });
}

const TOOL_ROUTE = /^\/app\/(generate|attack|brainstorm|factoids|ask|crossfire|history|library|timer|sparring|flowchart|settings)$/;

function getToolForPathname(pathname: string): string | undefined {
  return TOOL_ROUTE.exec(normalizePathname(pathname))?.[1];
}

type RouteFallback = {
  variant: RouteSkeletonVariant;
  label: string;
  labelKey?: string;
};

const DEFAULT_ROUTE_FALLBACK: RouteFallback = { variant: "public", label: "Page", labelKey: "common.page" };

const ROUTE_FALLBACKS: Record<string, RouteFallback> = {
  "/": { variant: "public", label: site.product },
  "/terms": { variant: "public", label: "Terms", labelKey: "footer.terms" },
  "/privacy": { variant: "public", label: "Privacy", labelKey: "footer.privacy" },
  "/about": { variant: "public", label: "About", labelKey: "footer.about" },
  "/contact": { variant: "public", label: "Contact", labelKey: "footer.contact" },
  "/press": { variant: "public", label: "Press kit", labelKey: "footer.press" },
  "/login": { variant: "public", label: "Sign in", labelKey: "login.title" },
  "/auth/callback": { variant: "public", label: "Sign in", labelKey: "login.title" },
  "/app": { variant: "home-grid", label: "Tools", labelKey: "nav.tools" },
  "/app/debate": { variant: "settings/list", label: "Current debate", labelKey: "nav.currentDebate" },
  "/app/workspaces": { variant: "settings/list", label: "Workspaces", labelKey: "nav.workspaces" },
  "/app/generate": { variant: "tool-form", label: "Generate", labelKey: "nav.generate" },
  "/app/attack": { variant: "tool-form", label: "Attack", labelKey: "nav.attack" },
  "/app/brainstorm": { variant: "tool-form", label: "Brainstorm", labelKey: "nav.brainstorm" },
  "/app/factoids": { variant: "tool-form", label: "Factoids", labelKey: "nav.factoids" },
  "/app/crossfire": { variant: "tool-form", label: "Crossfire", labelKey: "nav.crossfire" },
  "/app/timer": { variant: "tool-form", label: "Timer", labelKey: "nav.timer" },
  "/app/flowchart": { variant: "tool-form", label: "Flowchart", labelKey: "nav.flowchart" },
  "/app/ask": { variant: "chat", label: "Ask", labelKey: "nav.ask" },
  "/app/sparring": { variant: "chat", label: "Sparring", labelKey: "nav.sparring" },
  "/app/history": { variant: "settings/list", label: "History", labelKey: "nav.history" },
  "/app/library": { variant: "settings/list", label: "Library", labelKey: "nav.library" },
  "/app/settings": { variant: "settings/list", label: "Settings", labelKey: "nav.settings" },
  "/app/admin": { variant: "admin/table", label: "Admin", labelKey: "settings.admin" },
};

function normalizePathname(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
}

function getRouteFallback(pathname: string): RouteFallback {
  const normalizedPathname = normalizePathname(pathname);
  if (/^\/share\/[^/]+$/.test(normalizedPathname)) {
    return { variant: "public", label: "Shared debate", labelKey: "sharedPage.title" };
  }
  return ROUTE_FALLBACKS[normalizedPathname] ?? DEFAULT_ROUTE_FALLBACK;
}

interface RouteErrorBoundaryProps {
  children: ReactNode;
  heading: string;
  reloadLabel: string;
  homeLabel: string;
  homeHref: string;
}

class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    console.error('Route rendering failed');
    captureException(toTelemetrySafeError(error, "Route rendering failed"), { boundary: "route" });
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center">
          <Owl pose="surprised" size={136} />
          <h1 className="font-display text-2xl font-[600] text-heading">{this.props.heading}</h1>
          <div className="flex flex-wrap justify-center gap-3">
            <button className={buttonVariants()} onClick={() => window.location.reload()}>
              {this.props.reloadLabel}
            </button>
            {/* A full navigation, so a broken route can't trap the user. */}
            <a href={this.props.homeHref} className={buttonVariants({ variant: 'outline' })}>
              {this.props.homeLabel}
            </a>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function LocalizedRouteErrorBoundary({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  return (
    <RouteErrorBoundary heading={t('routeError.heading')} reloadLabel={t('routeError.reload')} homeLabel={t('routeError.home')} homeHref={user ? '/app' : '/'}>
      {children}
    </RouteErrorBoundary>
  );
}

function ToolRouteAnalytics(): null {
  const location = useLocation();

  useEffect(() => {
    const tool = getToolForPathname(location.pathname);
    if (tool) captureProductEvent("tool_opened", { tool });
  }, [location.pathname]);

  return null;
}

/** signup_completed and trial_started, once per new account, and the account first_ai_success checks. AppLayout's trial banner shares this subscription read. */
function ActivationAnalytics(): null {
  const { user } = useAuth();
  const { tier, loading } = useSubscription();

  useEffect(() => {
    rememberActivationAccount(user ?? null);
    if (user) captureSignupCompleted(user);
  }, [user]);

  useEffect(() => {
    if (user && !loading) captureTrialStarted(user, tier);
  }, [user, tier, loading]);

  return null;
}

function useRouteLabel(pathname: string): { fallback: RouteFallback; label: string } {
  const { t } = useTranslation();
  const fallback = getRouteFallback(pathname);
  return { fallback, label: fallback.labelKey ? t(fallback.labelKey, fallback.label) : fallback.label };
}

/** The skeleton of the page being opened, shown while its session, layout or code loads. */
function PendingRoute() {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const { fallback, label } = useRouteLabel(pathname);
  return <RouteSkeleton variant={fallback.variant} label={label} statusText={t("common.openingPage", { page: label })} />;
}

/** The pending page before the signed-in layout exists, so it is the page's one <main>. */
function PendingAppRoute() {
  return (
    <main className="min-h-screen bg-background">
      <PendingRoute />
    </main>
  );
}

function RouteContent({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { label } = useRouteLabel(location.pathname);
  // A page that names itself better than its route (usePageLabel).
  const [pageLabel, setPageLabel] = useState<string | null>(null);
  usePrivateRouteHead(location.pathname, pageLabel ?? label);

  return (
    <PageLabelProvider value={setPageLabel}>
      <LocalizedRouteErrorBoundary key={location.pathname}>
        <Suspense fallback={<PendingRoute />}>{children}</Suspense>
      </LocalizedRouteErrorBoundary>
    </PageLabelProvider>
  );
}

/** The tour is optional: when it cannot load or breaks, the page carries on without it. */
class TourErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    captureException(toTelemetrySafeError(error, "Onboarding tour failed"), { boundary: "tour" });
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Opens the product tour for an account that has not finished it. Rendered only under RequireAuth. */
function OptionalOnboardingTour() {
  const location = useLocation();
  const userId = useAuth().user?.id;
  const completed = useOnboardingStore((state) => hasCompletedOnboarding(state, userId));
  const isTourRunning = useOnboardingStore((state) => state.isTourRunning);
  const claimLegacyCompletion = useOnboardingStore((state) => state.claimLegacyCompletion);
  // A tour left running by the previous account never opens for one that finished it.
  const shouldLoadTour = !completed && (isTourRunning || location.pathname === "/app");

  useEffect(() => {
    if (userId) claimLegacyCompletion(userId);
  }, [claimLegacyCompletion, userId]);

  if (!userId || !shouldLoadTour) return null;

  return (
    <TourErrorBoundary>
      <Suspense fallback={null}>
        {/* Keyed by account, so one account's half-finished tour never carries into the next. */}
        <OnboardingTour key={userId} userId={userId} />
      </Suspense>
    </TourErrorBoundary>
  );
}

/**
 * A new page starts at the top. Router links keep the window's scroll position, so a
 * footer link would open Terms at its bottom. Back and Forward (POP) keep the browser's
 * own restoration, and #anchor links scroll themselves.
 */
function ScrollToTopOnNavigate(): null {
  const { pathname, hash } = useLocation();
  const navigationType = useNavigationType();
  const previous = useRef({ pathname, hash });
  useEffect(() => {
    // Only a new page: query-only updates (History's ?tab=) keep their place.
    const changed = previous.current.pathname !== pathname || previous.current.hash !== hash;
    previous.current = { pathname, hash };
    if (!changed || navigationType === "POP" || hash) return;
    // Instant: the page's own smooth scrolling would glide a new page up from the old position.
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    // Tab and screen readers go on from the new page, not from the link that opened it.
    const main = document.getElementById(MAIN_CONTENT_ID);
    if (main && !main.contains(document.activeElement)) focusLandmark(main);
  }, [pathname, hash, navigationType]);
  return null;
}

/**
 * A ?lang= reached inside the app (a link from elsewhere in it): switch to it and
 * drop it from the address. mountApp handles the one a page opens with.
 */
function UrlLanguage(): null {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (chooseUrlLanguage(search)) navigate({ pathname, search: searchWithoutLanguage(search), hash }, { replace: true });
  }, [hash, navigate, pathname, search]);
  return null;
}

function AppRoutes() {
  useSessionStorageSync();

  return (
    <Routes>
          {/* Public Routes */}
          <Route path="/" element={<RouteContent><LandingPage /></RouteContent>} />
          {/* /hu, /es and their free tools: the same pages in that language, each at its own address. */}
          {LOCALIZED_PAGES.map(({ path, route, language, Page }) => (
            <Route key={path} path={path} element={<RouteContent><LocalizedRoute route={route} language={language}><Page /></LocalizedRoute></RouteContent>} />
          ))}
          <Route path="/terms" element={<RouteContent><TermsPage /></RouteContent>} />
          <Route path="/privacy" element={<RouteContent><PrivacyPage /></RouteContent>} />
          <Route path="/about" element={<RouteContent><AboutPage /></RouteContent>} />
          <Route path="/contact" element={<RouteContent><ContactPage /></RouteContent>} />
          <Route path="/press" element={<RouteContent><PressPage /></RouteContent>} />
          <Route path="/ai-debate" element={<RouteContent><AiDebatePage /></RouteContent>} />
          <Route path="/motion" element={<RouteContent><DailyMotionArchivePage /></RouteContent>} />
          <Route path="/motion/:number" element={<RouteContent><DailyMotionPage /></RouteContent>} />
          <Route path="/login" element={<RouteContent><LoginPage /></RouteContent>} />
          <Route path={AUTH_CALLBACK_PATH} element={<RouteContent><AuthCallbackPage /></RouteContent>} />
          <Route path="/share/:code" element={<RouteContent><SharedPage /></RouteContent>} />
          <Route path="/tools" element={<RouteContent><ToolsHubPage /></RouteContent>} />
          <Route path="/tools/debate-timer" element={<RouteContent><DebateTimerToolPage /></RouteContent>} />
          <Route path="/tools/debate-motion-generator" element={<RouteContent><MotionGeneratorToolPage /></RouteContent>} />
          <Route path="/tools/debate-flow-sheet" element={<RouteContent><FlowSheetToolPage /></RouteContent>} />
          <Route path="/tools/speech-time-calculator" element={<RouteContent><SpeechTimeCalculatorToolPage /></RouteContent>} />

          {/* Protected App Routes */}
          <Route
            element={
              <RequireAuth fallback={<PendingAppRoute />}>
                <ToolRouteAnalytics />
                <ActivationAnalytics />
                <OptionalOnboardingTour />
                <AppLayout />
              </RequireAuth>
            }
          >
            <Route path="/app" element={<RouteContent><HomePage /></RouteContent>} />
            <Route path="/app/debate" element={<RouteContent><CurrentDebatePage /></RouteContent>} />
            {COLLABORATION_URL && (
              <>
                <Route path="/app/workspaces" element={<RouteContent><WorkspacesPage /></RouteContent>} />
                <Route path="/app/workspaces/invite" element={<RouteContent><WorkspaceInvitePage /></RouteContent>} />
                <Route path="/app/workspaces/:workspaceId" element={<RouteContent><WorkspacePage /></RouteContent>} />
              </>
            )}
            <Route path="/app/generate" element={<RouteContent><GeneratePage /></RouteContent>} />
            <Route path="/app/attack" element={<RouteContent><AttackPage /></RouteContent>} />
            <Route path="/app/brainstorm" element={<RouteContent><BrainstormPage /></RouteContent>} />
            <Route path="/app/factoids" element={<RouteContent><FactoidsPage /></RouteContent>} />
            <Route path="/app/ask" element={<RouteContent><AskPage /></RouteContent>} />
            <Route path="/app/crossfire" element={<RouteContent><CrossfirePage /></RouteContent>} />
            <Route path="/app/history" element={<RouteContent><HistoryPage /></RouteContent>} />
            <Route path="/app/library" element={<RouteContent><LibraryPage /></RouteContent>} />
            <Route path="/app/timer" element={<RouteContent><TimerPage /></RouteContent>} />
            <Route path="/app/sparring" element={<RouteContent><SparringPage /></RouteContent>} />
            <Route path="/app/flowchart" element={<RouteContent><FlowchartPage /></RouteContent>} />
            <Route path="/app/settings" element={<RouteContent><SettingsPage /></RouteContent>} />
            {/* Billing lives in Settings (QB-12). */}
            <Route path="/app/billing" element={<Navigate to="/app/settings#subscription" replace />} />
            <Route path="/app/admin" element={<RouteContent><AdminPage /></RouteContent>} />
          </Route>
          <Route path="*" element={<RouteContent><NotFound /></RouteContent>} />
    </Routes>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <AccountQueryCache />
      <ThemeProvider>
        <TooltipProvider delayDuration={200}>
          <Toaster />
          <OfflineIndicator />
          <StagingBanner />
          <BrowserRouter useTransitions={false}>
            <ScrollToTopOnNavigate />
            <UrlLanguage />
            <LocalizedRouteErrorBoundary>
              <AppRoutes />
            </LocalizedRouteErrorBoundary>
          </BrowserRouter>
        </TooltipProvider>
      </ThemeProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
