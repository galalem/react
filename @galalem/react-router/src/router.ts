import { authGuard, rolesGuard, runGuards } from "./guards";
import { createHistory } from "./history";
import { matchPath } from "./matcher";
import { resolvePath, resolveRedirect } from "./resolve";
import { flattenRoutes } from "./tree";
import type {
  AuthConfig,
  CreateRouterOptions,
  FlatRoute,
  Guard,
  MetaConfig,
  MetaMap,
  RouteContext,
  RouteData,
  RouteDataConfig,
  RouteDataResolver,
  RouteParams,
  Router,
  RouterState,
  RouterStateListener,
} from "./types";

function resolveMeta(
  config: MetaConfig | undefined,
  context: RouteContext,
): MetaMap {
  if (!config) return {};
  return typeof config === "function" ? config(context) : config;
}

function compileGuards(
  route: FlatRoute,
  authConfiguration: AuthConfig | undefined,
): Guard[] {
  const guards: Guard[] = [];

  if (route.auth) {
    if (!authConfiguration) {
      throw new Error(
        `Route "${route.path}" requires auth, but no auth config was provided to createRouter.`,
      );
    }
    guards.push(authGuard(authConfiguration));
  }

  if (route.roles.length > 0) {
    if (!authConfiguration) {
      throw new Error(
        `Route "${route.path}" requires roles, but no auth config was provided to createRouter.`,
      );
    }
    guards.push(rolesGuard(route.roles, authConfiguration));
  }

  guards.push(...route.guards);
  return guards;
}

function parseQuery(search: string): Record<string, string> {
  const query: Record<string, string> = {};
  const parameters = new URLSearchParams(search);
  for (const [key, value] of parameters) query[key] = value;
  return query;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// Merges data layers outermost-first, so a child's keys win over its group's.
// A resolver that returns nothing contributes no keys.
function mergeLayers(
  layers: (RouteData | undefined)[],
): RouteData | undefined {
  let merged: RouteData | undefined;
  for (const layer of layers) {
    if (layer) merged = merged ? { ...merged, ...layer } : layer;
  }
  return merged;
}

const isResolver = (config: RouteDataConfig): config is RouteDataResolver =>
  typeof config === "function";

// Route data is the base; the navigation payload extends it, winning on
// shared keys. A payload that isn't a plain object (string, array, class
// instance) can't be merged, so it replaces the route data outright.
function resolveData(
  routeData: RouteData | undefined,
  navigationData: unknown,
): unknown {
  if (navigationData === undefined) return routeData;
  if (routeData === undefined || !isPlainObject(navigationData)) {
    return navigationData;
  }
  return { ...routeData, ...navigationData };
}

const DEFAULT_REDIRECT_PARAM = "redirectUrl";

// Same-origin absolute paths only. Protects against open-redirect attacks
// via `?redirectUrl=//evil.com` or `?redirectUrl=javascript:...`.
function isSafeRedirectPath(candidate: unknown): candidate is string {
  return (
    typeof candidate === "string" &&
    candidate.startsWith("/") &&
    !candidate.startsWith("//")
  );
}

export function createRouter(options: CreateRouterOptions): Router {
  const flatRoutes = flattenRoutes(options.routes);
  const guardsByRoute = new Map<FlatRoute, Guard[]>();
  for (const route of flatRoutes) {
    guardsByRoute.set(route, compileGuards(route, options.auth));
  }

  const history = createHistory();
  const listeners = new Set<RouterStateListener>();

  let navigationGeneration = 0;
  let state: RouterState = {
    path: history.current(),
    pattern: null,
    params: {},
    search: history.currentSearch(),
    query: parseQuery(history.currentSearch()),
    hash: history.currentHash(),
    component: null,
    layouts: [],
    meta: {},
    data: history.currentData(),
    error: null,
  };

  let resolveReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });

  const setState = (next: RouterState): void => {
    state = next;
    for (const listener of listeners) listener(state);
    if (state.component !== null || state.error !== null) {
      resolveReady();
    }
  };

  const findMatch = (
    path: string,
  ): { route: FlatRoute; params: RouteParams } | null => {
    for (const route of flatRoutes) {
      const result = matchPath(route.path, path);
      if (result) return { route, params: result.params };
    }
    return null;
  };

  const navigate = async (path: string): Promise<void> => {
    const generation = ++navigationGeneration;
    const search = history.currentSearch();
    const query = parseQuery(search);
    const hash = history.currentHash();
    const navigationData = history.currentData();
    const match = findMatch(path);

    if (!match) {
      setState({
        path,
        pattern: null,
        params: {},
        search,
        query,
        hash,
        component: null,
        layouts: [],
        meta: {},
        data: navigationData,
        error: 404,
      });
      return;
    }

    const dataLayers = match.route.data;
    // What's known before resolvers run: object-form layers plus the payload.
    const preliminaryData = resolveData(
      mergeLayers(dataLayers.map((layer) => (isResolver(layer) ? undefined : layer))),
      navigationData,
    );
    const guards = guardsByRoute.get(match.route)!;
    const user = options.auth ? (await options.auth.currentUser()) ?? null : null;
    if (generation !== navigationGeneration) return;
    const context: RouteContext = {
      path,
      pattern: match.route.path,
      search,
      hash,
      params: match.params,
      user,
      data: preliminaryData,
    };

    const result = await runGuards(guards, context);
    if (generation !== navigationGeneration) return;

    if (result === true) {
      let data = preliminaryData;
      // Resolvers run only once every guard has passed, all in parallel.
      if (dataLayers.some(isResolver)) {
        try {
          const resolvedLayers = await Promise.all(
            dataLayers.map((layer) => (isResolver(layer) ? layer(context) : layer)),
          );
          if (generation !== navigationGeneration) return;
          data = resolveData(mergeLayers(resolvedLayers), navigationData);
        } catch (error) {
          if (generation !== navigationGeneration) return;
          console.error(error);
          setState({
            path,
            pattern: match.route.path,
            params: match.params,
            search,
            query,
            hash,
            component: null,
            layouts: [],
            meta: {},
            data: preliminaryData,
            error: 500,
          });
          return;
        }
      }

      setState({
        path,
        pattern: match.route.path,
        params: match.params,
        search,
        query,
        hash,
        component: match.route.component,
        layouts: match.route.layouts,
        meta: resolveMeta(match.route.meta, { ...context, data }),
        data,
        error: null,
      });
      return;
    }

    if ("redirect" in result) {
      history.replace(resolveRedirect(result.redirect));
      return;
    }

    if ("deny" in result) {
      setState({
        path,
        pattern: match.route.path,
        params: match.params,
        search,
        query,
        hash,
        component: null,
        layouts: [],
        meta: {},
        data: preliminaryData,
        error: 403,
      });
      return;
    }

    setState({
      path,
      pattern: match.route.path,
      params: match.params,
      search,
      query,
      hash,
      component: null,
      layouts: [],
      meta: {},
      data: preliminaryData,
      error: result.error,
    });
  };

  const historyUnsubscribe = history.subscribe((path) => {
    void navigate(path);
  });

  void navigate(history.current());

  const redirectParameterName =
    options.auth?.redirectParam === false
      ? null
      : options.auth?.redirectParam ?? DEFAULT_REDIRECT_PARAM;

  // A relative `to` resolves against the route the app is currently showing,
  // not `window.location` — during a pending navigation the browser URL has
  // already moved on, while `state.path` is still the route on screen.
  const currentBase = (): string => state.path + state.search;

  return {
    push: (to, data) => history.push(resolvePath(to, currentBase()), data),
    replace: (to, data) => history.replace(resolvePath(to, currentBase()), data),
    back: () => history.back(),
    forward: () => history.forward(),
    reload: () => {
      void navigate(history.current());
    },
    setMeta: (meta) => {
      setState({ ...state, meta: { ...state.meta, ...meta } });
    },
    setData: (data) => {
      const current = isPlainObject(state.data) ? state.data : undefined;
      setState({ ...state, data: resolveData(current, data) });
    },
    redirect: (fallback = "/") => {
      const candidate = redirectParameterName
        ? state.query[redirectParameterName]
        : undefined;
      const target = isSafeRedirectPath(candidate) ? candidate : fallback;
      history.replace(target);
    },
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    errors: options.errors ?? {},
    suspenseFallback: options.suspenseFallback ?? null,
    destroy: () => {
      historyUnsubscribe();
      history.destroy();
      listeners.clear();
    },
    ready,
  };
}
