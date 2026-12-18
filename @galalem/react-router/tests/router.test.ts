// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentType, ReactNode } from "react";
import type { Guard, LayoutComponent, Router } from "../src/types";
import { createRouter } from "../src/router";

const Home: ComponentType = () => null;
const Dashboard: ComponentType = () => null;
const UserDetail: ComponentType = () => null;
const Admin: ComponentType = () => null;
const Login: ComponentType = () => null;
const Forbidden: ComponentType = () => null;
const NotFound: ComponentType = () => null;
const TooMany: ComponentType = () => null;

const AdminShell: LayoutComponent = ({ children }: { children: ReactNode }) =>
  children as ReactNode as null;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

let routers: Router[] = [];
function trackRouter(router: Router): Router {
  routers.push(router);
  return router;
}

beforeEach(() => {
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  for (const router of routers) router.destroy();
  routers = [];
});

describe("createRouter — basic matching", () => {
  it("matches the initial path on mount", async () => {
    const router = trackRouter(
      createRouter({
        routes: [{ path: "/", component: Home }],
      }),
    );
    await flush();
    const state = router.getState();
    expect(state.path).toBe("/");
    expect(state.component).toBe(Home);
    expect(state.error).toBeNull();
  });

  it("sets error 404 when no route matches", async () => {
    window.history.replaceState({}, "", "/nope");
    const router = trackRouter(
      createRouter({ routes: [{ path: "/", component: Home }] }),
    );
    await flush();
    expect(router.getState().error).toBe(404);
    expect(router.getState().component).toBeNull();
  });

  it("push navigates and re-matches", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/dashboard", component: Dashboard },
        ],
      }),
    );
    await flush();
    router.push("/dashboard");
    await flush();
    expect(router.getState().component).toBe(Dashboard);
    expect(router.getState().path).toBe("/dashboard");
  });

  it("captures params from a matched route", async () => {
    window.history.replaceState({}, "", "/users/42");
    const router = trackRouter(
      createRouter({
        routes: [{ path: "/users/:id", component: UserDetail }],
      }),
    );
    await flush();
    expect(router.getState().params).toEqual({ id: "42" });
  });

  it("first-matching route wins (order matters)", async () => {
    window.history.replaceState({}, "", "/users/42");
    const First: ComponentType = () => null;
    const Second: ComponentType = () => null;
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/users/:id", component: First },
          { path: "/users/:id", component: Second },
        ],
      }),
    );
    await flush();
    expect(router.getState().component).toBe(First);
  });
});

describe("createRouter — query and hash", () => {
  it("carries the parsed query object on state", async () => {
    window.history.replaceState({}, "", "/users?tab=settings&page=2");
    const router = trackRouter(
      createRouter({ routes: [{ path: "/users", component: Home }] }),
    );
    await router.ready;
    expect(router.getState().search).toBe("?tab=settings&page=2");
    expect(router.getState().query).toEqual({ tab: "settings", page: "2" });
  });

  it("empty query object when no search string is present", async () => {
    const router = trackRouter(
      createRouter({ routes: [{ path: "/", component: Home }] }),
    );
    await router.ready;
    expect(router.getState().search).toBe("");
    expect(router.getState().query).toEqual({});
  });

  it("carries the hash", async () => {
    window.history.replaceState({}, "", "/#top");
    const router = trackRouter(
      createRouter({ routes: [{ path: "/", component: Home }] }),
    );
    await router.ready;
    expect(router.getState().hash).toBe("#top");
  });

  it("push with query updates state.query", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/search", component: Home },
        ],
      }),
    );
    await router.ready;
    router.push("/search?q=hello");
    await flush();
    expect(router.getState().path).toBe("/search");
    expect(router.getState().query).toEqual({ q: "hello" });
  });
});

describe("createRouter — layouts", () => {
  it("passes the layout stack from the matched flat route into state", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          {
            prefix: "/admin",
            layout: AdminShell,
            children: [{ path: "/", component: Admin }],
          },
        ],
      }),
    );
    window.history.replaceState({}, "", "/admin");
    router.reload();
    await flush();
    expect(router.getState().layouts).toEqual([AdminShell]);
    expect(router.getState().component).toBe(Admin);
  });
});

describe("createRouter — matched pattern", () => {
  it("exposes the matched route's pattern alongside the concrete path", async () => {
    window.history.replaceState({}, "", "/users/42");
    const router = trackRouter(
      createRouter({ routes: [{ path: "/users/:id", component: UserDetail }] }),
    );
    await flush();
    expect(router.getState().path).toBe("/users/42");
    expect(router.getState().pattern).toBe("/users/:id");
  });

  it("joins prefix() groups into the pattern", async () => {
    window.history.replaceState({}, "", "/admin/teams/7/members/3");
    const router = trackRouter(
      createRouter({
        routes: [
          {
            prefix: "/admin",
            children: [
              {
                prefix: "/teams/:teamId",
                children: [{ path: "/members/:memberId", component: UserDetail }],
              },
            ],
          },
        ],
      }),
    );
    await flush();
    expect(router.getState().pattern).toBe("/admin/teams/:teamId/members/:memberId");
    expect(router.getState().params).toEqual({ teamId: "7", memberId: "3" });
  });

  it("follows first-match precedence when patterns overlap", async () => {
    window.history.replaceState({}, "", "/users/new");
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/users/new", component: Dashboard },
          { path: "/users/:id", component: UserDetail },
        ],
      }),
    );
    await flush();
    expect(router.getState().pattern).toBe("/users/new");
  });

  it("is null before the initial navigation settles and on a 404", async () => {
    window.history.replaceState({}, "", "/nope");
    const router = trackRouter(
      createRouter({ routes: [{ path: "/", component: Home }] }),
    );
    expect(router.getState().pattern).toBeNull();
    await flush();
    expect(router.getState().error).toBe(404);
    expect(router.getState().pattern).toBeNull();
  });

  it("updates on push and resets to null when the next path matches nothing", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/users/:id", component: UserDetail },
        ],
      }),
    );
    await flush();
    expect(router.getState().pattern).toBe("/");
    router.push("/users/9");
    await flush();
    expect(router.getState().pattern).toBe("/users/:id");
    router.push("/missing");
    await flush();
    expect(router.getState().pattern).toBeNull();
  });

  it("reports the redirect target's pattern after a guard redirect", async () => {
    const toLogin: Guard = () => ({ redirect: "/login" });
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/login", component: Login },
          { path: "/private/:id", component: Dashboard, guards: [toLogin] },
        ],
      }),
    );
    router.push("/private/5");
    await flush();
    await flush();
    expect(router.getState().path).toBe("/login");
    expect(router.getState().pattern).toBe("/login");
  });

  it("keeps the pattern of a route that a guard rejects", async () => {
    const deny: Guard = () => ({ deny: true });
    const rateLimit: Guard = () => ({ error: 429 });
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/admin/:section", component: Admin, guards: [deny] },
          { path: "/limited/:id", component: Dashboard, guards: [rateLimit] },
        ],
      }),
    );
    router.push("/admin/users");
    await flush();
    expect(router.getState().error).toBe(403);
    expect(router.getState().pattern).toBe("/admin/:section");
    router.push("/limited/1");
    await flush();
    expect(router.getState().error).toBe(429);
    expect(router.getState().pattern).toBe("/limited/:id");
  });

  it("keeps the pattern when a data function throws", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    window.history.replaceState({}, "", "/reports/1");
    const router = trackRouter(
      createRouter({
        routes: [
          {
            path: "/reports/:id",
            component: Dashboard,
            data: () => {
              throw new Error("boom");
            },
          },
        ],
      }),
    );
    await flush();
    expect(router.getState().error).toBe(500);
    expect(router.getState().pattern).toBe("/reports/:id");
    consoleError.mockRestore();
  });

  it("passes the pattern to guards and meta functions via RouteContext", async () => {
    const seen: string[] = [];
    const record: Guard = (ctx) => {
      seen.push(ctx.pattern);
      return true;
    };
    window.history.replaceState({}, "", "/shop/items/3");
    const router = trackRouter(
      createRouter({
        routes: [
          {
            prefix: "/shop",
            guards: [record],
            children: [
              {
                path: "/items/:id",
                component: Dashboard,
                meta: (ctx) => ({ title: ctx.pattern }),
              },
            ],
          },
        ],
      }),
    );
    await flush();
    expect(seen).toEqual(["/shop/items/:id"]);
    expect(router.getState().meta.title).toBe("/shop/items/:id");
  });

  it("survives setMeta and setData", async () => {
    window.history.replaceState({}, "", "/users/1");
    const router = trackRouter(
      createRouter({ routes: [{ path: "/users/:id", component: UserDetail }] }),
    );
    await flush();
    router.setMeta({ title: "x" });
    router.setData({ a: 1 });
    expect(router.getState().pattern).toBe("/users/:id");
  });
});

describe("createRouter — guards", () => {
  it("redirects to loginPath when auth is required and no user is present", async () => {
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: () => null,
          loginPath: "/login",
        },
        routes: [
          { path: "/login", component: Login },
          { path: "/dashboard", component: Dashboard, auth: true },
        ],
      }),
    );
    router.push("/dashboard");
    await flush();
    await flush();
    expect(router.getState().path).toBe("/login");
    expect(router.getState().component).toBe(Login);
  });

  it("passes when auth is satisfied", async () => {
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: () => ({ id: 1 }),
          loginPath: "/login",
        },
        routes: [
          { path: "/", component: Home },
          { path: "/dashboard", component: Dashboard, auth: true },
        ],
      }),
    );
    router.push("/dashboard");
    await flush();
    expect(router.getState().component).toBe(Dashboard);
  });

  it("renders error 403 on { deny: true }", async () => {
    const deny: Guard = () => ({ deny: true });
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/blocked", component: Dashboard, guards: [deny] },
        ],
      }),
    );
    router.push("/blocked");
    await flush();
    expect(router.getState().error).toBe(403);
    expect(router.getState().component).toBeNull();
  });

  it("renders the error code from { error: N }", async () => {
    const rateLimit: Guard = () => ({ error: 429 });
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/limited", component: Dashboard, guards: [rateLimit] },
        ],
      }),
    );
    router.push("/limited");
    await flush();
    expect(router.getState().error).toBe(429);
  });

  it("throws at createRouter when auth: true but no auth config", () => {
    expect(() =>
      createRouter({
        routes: [{ path: "/", component: Home, auth: true }],
      }),
    ).toThrow(/auth/);
  });

  it("throws at createRouter when roles are used but no auth config", () => {
    expect(() =>
      createRouter({
        routes: [{ path: "/", component: Home, roles: ["admin"] }],
      }),
    ).toThrow(/auth/);
  });

  it("enforces roles via expression semantics — renders 403 in place, no redirect", async () => {
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: () => ({ roles: ["viewer"] }),
          userRoles: (user) => (user as { roles: string[] }).roles,
          loginPath: "/login",
        },
        errors: { 403: Forbidden },
        routes: [
          { path: "/login", component: Login },
          { path: "/admin", component: Admin, auth: true, roles: ["admin"] },
        ],
      }),
    );
    router.push("/admin");
    await flush();
    await flush();
    // Path stays on /admin; the 403 error surfaces in state and gets rendered in place.
    expect(router.getState().path).toBe("/admin");
    expect(router.getState().error).toBe(403);
    expect(router.getState().component).toBeNull();
    expect(router.getState().layouts).toEqual([]);
  });
});

describe("createRouter — async auth config", () => {
  it("awaits an async currentUser before running guards", async () => {
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: async () => ({ id: 1 }),
          loginPath: "/login",
        },
        routes: [
          { path: "/login", component: Login },
          { path: "/dashboard", component: Dashboard, auth: true },
        ],
      }),
    );
    router.push("/dashboard");
    await router.ready;
    await flush();
    expect(router.getState().path).toBe("/dashboard");
    expect(router.getState().component).toBe(Dashboard);
  });

  it("redirects to loginPath when async currentUser resolves to null", async () => {
    window.history.replaceState({}, "", "/dashboard");
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: async () => null,
          loginPath: "/login",
        },
        routes: [
          { path: "/login", component: Login },
          { path: "/dashboard", component: Dashboard, auth: true },
        ],
      }),
    );
    await router.ready;
    expect(router.getState().path).toBe("/login");
    expect(router.getState().component).toBe(Login);
  });

  it("awaits an async userRoles for role-gated routes", async () => {
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: async () => ({ id: 1 }),
          userRoles: async () => ["admin"],
          loginPath: "/login",
        },
        routes: [
          { path: "/login", component: Login },
          { path: "/admin", component: Admin, auth: true, roles: ["admin"] },
        ],
      }),
    );
    router.push("/admin");
    await router.ready;
    await flush();
    expect(router.getState().path).toBe("/admin");
    expect(router.getState().component).toBe(Admin);
  });

  it("renders 403 when async userRoles resolves without the required role", async () => {
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: async () => ({ id: 1 }),
          userRoles: async () => ["viewer"],
          loginPath: "/login",
        },
        routes: [
          { path: "/login", component: Login },
          { path: "/admin", component: Admin, auth: true, roles: ["admin"] },
        ],
      }),
    );
    router.push("/admin");
    await router.ready;
    await flush();
    expect(router.getState().path).toBe("/admin");
    expect(router.getState().error).toBe(403);
    expect(router.getState().component).toBeNull();
  });

  it("passes the resolved async user through RouteContext to custom guards", async () => {
    let seenUser: unknown = "not captured";
    const capture: Guard = (ctx) => {
      seenUser = ctx.user;
      return true;
    };
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: async () => ({ id: 42, name: "Ada" }),
          loginPath: "/login",
        },
        routes: [
          { path: "/", component: Home, guards: [capture] },
        ],
      }),
    );
    await router.ready;
    expect(seenUser).toEqual({ id: 42, name: "Ada" });
  });

  it("still accepts sync currentUser / userRoles (backwards compatible)", async () => {
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: () => ({ roles: ["admin"] }),
          userRoles: (user) => (user as { roles: string[] }).roles,
          loginPath: "/login",
        },
        routes: [
          { path: "/login", component: Login },
          { path: "/admin", component: Admin, auth: true, roles: ["admin"] },
        ],
      }),
    );
    router.push("/admin");
    await router.ready;
    await flush();
    expect(router.getState().component).toBe(Admin);
  });
});

describe("createRouter — subscribers", () => {
  it("notifies subscribers on navigation", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/dashboard", component: Dashboard },
        ],
      }),
    );
    await flush();
    const listener = vi.fn();
    router.subscribe(listener);

    router.push("/dashboard");
    await flush();

    expect(listener).toHaveBeenCalled();
    expect(listener.mock.calls.at(-1)?.[0].component).toBe(Dashboard);
  });

  it("unsubscribing stops future notifications", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/other", component: Dashboard },
        ],
      }),
    );
    await flush();
    const listener = vi.fn();
    const unsubscribe = router.subscribe(listener);
    unsubscribe();

    router.push("/other");
    await flush();

    expect(listener).not.toHaveBeenCalled();
  });
});

describe("createRouter — errors map", () => {
  it("exposes the user-supplied errors map on the router", () => {
    const router = trackRouter(
      createRouter({
        errors: { 403: Forbidden, 404: NotFound, 429: TooMany },
        routes: [{ path: "/", component: Home }],
      }),
    );
    expect(router.errors).toEqual({
      403: Forbidden,
      404: NotFound,
      429: TooMany,
    });
  });

  it("defaults errors to an empty object when omitted", () => {
    const router = trackRouter(
      createRouter({ routes: [{ path: "/", component: Home }] }),
    );
    expect(router.errors).toEqual({});
  });
});

describe("createRouter — ready", () => {
  it("resolves once the initial match is complete", async () => {
    const router = trackRouter(
      createRouter({ routes: [{ path: "/", component: Home }] }),
    );
    await router.ready;
    expect(router.getState().component).toBe(Home);
  });

  it("resolves once the initial 404 is set (no match)", async () => {
    window.history.replaceState({}, "", "/nope");
    const router = trackRouter(
      createRouter({ routes: [{ path: "/", component: Home }] }),
    );
    await router.ready;
    expect(router.getState().error).toBe(404);
  });

  it("waits for a redirect chain to terminate before resolving", async () => {
    window.history.replaceState({}, "", "/dashboard");
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: () => null,
          loginPath: "/login",
        },
        routes: [
          { path: "/login", component: Login },
          { path: "/dashboard", component: Dashboard, auth: true },
        ],
      }),
    );

    await router.ready;
    expect(router.getState().path).toBe("/login");
    expect(router.getState().component).toBe(Login);
  });

  it("stays resolved after subsequent navigations", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/dashboard", component: Dashboard },
        ],
      }),
    );
    await router.ready;

    router.push("/dashboard");
    await flush();

    // ready is a one-shot promise — still resolved.
    await expect(router.ready).resolves.toBeUndefined();
  });
});

describe("createRouter — reload and stale navigation", () => {
  it("reload re-runs the guards for the current path", async () => {
    let allow = false;
    const guard: Guard = () => (allow ? true : { deny: true });
    const router = trackRouter(
      createRouter({
        routes: [{ path: "/", component: Home, guards: [guard] }],
      }),
    );
    await flush();
    expect(router.getState().error).toBe(403);

    allow = true;
    router.reload();
    await flush();
    expect(router.getState().error).toBeNull();
    expect(router.getState().component).toBe(Home);
  });
});

describe("createRouter — meta (static)", () => {
  it("resolves a plain object meta into state", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          {
            path: "/",
            component: Home,
            meta: {
              title: "Home | MyApp",
              description: "Welcome",
              "og:title": "Home",
            },
          },
        ],
      }),
    );
    await router.ready;
    expect(router.getState().meta).toEqual({
      title: "Home | MyApp",
      description: "Welcome",
      "og:title": "Home",
    });
  });

  it("resolves a function meta with route context (params + query)", async () => {
    window.history.replaceState({}, "", "/users/42?tab=roles");
    const router = trackRouter(
      createRouter({
        routes: [
          {
            path: "/users/:id",
            component: UserDetail,
            meta: (ctx) => ({
              title: `User ${ctx.params.id}${ctx.search}`,
            }),
          },
        ],
      }),
    );
    await router.ready;
    expect(router.getState().meta.title).toBe("User 42?tab=roles");
  });

  it("emits empty meta on 404", async () => {
    window.history.replaceState({}, "", "/nope");
    const router = trackRouter(
      createRouter({
        routes: [{ path: "/", component: Home, meta: { title: "Home" } }],
      }),
    );
    await router.ready;
    expect(router.getState().meta).toEqual({});
  });

  it("emits empty meta on a denied route (403)", async () => {
    const deny: Guard = () => ({ deny: true });
    const router = trackRouter(
      createRouter({
        routes: [
          {
            path: "/",
            component: Home,
            meta: { title: "Home" },
            guards: [deny],
          },
        ],
      }),
    );
    await router.ready;
    expect(router.getState().meta).toEqual({});
  });
});

describe("createRouter — setMeta (imperative)", () => {
  it("merges new keys into the current route's meta", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          {
            path: "/",
            component: Home,
            meta: { title: "Home", description: "Static desc" },
          },
        ],
      }),
    );
    await router.ready;

    router.setMeta({ title: "Home (fetched)" });
    expect(router.getState().meta).toEqual({
      title: "Home (fetched)",
      description: "Static desc",
    });
  });

  it("does not touch route-level keys that were not overridden", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          {
            path: "/",
            component: Home,
            meta: { title: "Home", "og:image": "hero.png" },
          },
        ],
      }),
    );
    await router.ready;

    router.setMeta({ "og:description": "Fetched later" });
    expect(router.getState().meta).toEqual({
      title: "Home",
      "og:image": "hero.png",
      "og:description": "Fetched later",
    });
  });

  it("is cleared on next navigation (state.meta resets to next route's meta)", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home, meta: { title: "Home" } },
          { path: "/dashboard", component: Dashboard, meta: { title: "Dash" } },
        ],
      }),
    );
    await router.ready;

    router.setMeta({ title: "Home (custom)" });
    expect(router.getState().meta.title).toBe("Home (custom)");

    router.push("/dashboard");
    await flush();
    expect(router.getState().meta.title).toBe("Dash");
  });
});

describe("createRouter — data (payload attached to navigations)", () => {
  it("push passes data into state and the RouteContext", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/dashboard", component: Dashboard },
        ],
      }),
    );
    await router.ready;

    router.push("/dashboard", { from: "sidebar", tab: 3 });
    await flush();
    expect(router.getState().data).toEqual({ from: "sidebar", tab: 3 });
  });

  it("data is undefined on URL-driven navigation (initial load)", async () => {
    window.history.replaceState(null, "", "/");
    const router = trackRouter(
      createRouter({ routes: [{ path: "/", component: Home }] }),
    );
    await router.ready;
    expect(router.getState().data).toBeUndefined();
  });

  it("replace also carries data", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/other", component: Dashboard },
        ],
      }),
    );
    await router.ready;

    router.replace("/other", { reason: "auto" });
    await flush();
    expect(router.getState().data).toEqual({ reason: "auto" });
  });

  it("data is exposed on the RouteContext given to guards", async () => {
    let seenData: unknown = "not captured";
    const captureGuard: Guard = (ctx) => {
      seenData = ctx.data;
      return true;
    };
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          {
            path: "/dashboard",
            component: Dashboard,
            guards: [captureGuard],
          },
        ],
      }),
    );
    await router.ready;

    router.push("/dashboard", { origin: "welcome-banner" });
    await flush();
    expect(seenData).toEqual({ origin: "welcome-banner" });
  });
});

describe("createRouter — static route data", () => {
  it("exposes route data on URL-driven navigation", async () => {
    window.history.replaceState(null, "", "/dashboard");
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/dashboard", component: Dashboard, data: { panel: "main" } },
        ],
      }),
    );
    await router.ready;
    expect(router.getState().data).toEqual({ panel: "main" });
  });

  it("extends route data with the navigation payload, payload keys winning", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          {
            prefix: "/app",
            data: { section: "app", panel: "main" },
            children: [
              { path: "/dashboard", component: Dashboard, data: { tab: 1 } },
            ],
          },
        ],
      }),
    );
    await router.ready;

    router.push("/app/dashboard", { panel: "sidebar", from: "nav" });
    await flush();
    expect(router.getState().data).toEqual({
      section: "app",
      panel: "sidebar",
      tab: 1,
      from: "nav",
    });

    router.replace("/app/dashboard");
    await flush();
    expect(router.getState().data).toEqual({
      section: "app",
      panel: "main",
      tab: 1,
    });
  });

  it("a non-object payload replaces route data outright", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/dashboard", component: Dashboard, data: { panel: "main" } },
        ],
      }),
    );
    await router.ready;

    router.push("/dashboard", "raw");
    await flush();
    expect(router.getState().data).toBe("raw");

    router.push("/dashboard", ["a", "b"]);
    await flush();
    expect(router.getState().data).toEqual(["a", "b"]);
  });

  it("does not mutate the declared route data", async () => {
    const declared = { panel: "main" };
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/dashboard", component: Dashboard, data: declared },
        ],
      }),
    );
    await router.ready;

    router.push("/dashboard", { panel: "sidebar" });
    await flush();
    expect(declared).toEqual({ panel: "main" });
  });

  it("guards see the merged data", async () => {
    let seenData: unknown = "not captured";
    const captureGuard: Guard = (ctx) => {
      seenData = ctx.data;
      return true;
    };
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          {
            path: "/dashboard",
            component: Dashboard,
            data: { requiresTour: true },
            guards: [captureGuard],
          },
        ],
      }),
    );
    await router.ready;

    router.push("/dashboard", { origin: "welcome-banner" });
    await flush();
    expect(seenData).toEqual({ requiresTour: true, origin: "welcome-banner" });
  });
});

describe("createRouter — data resolvers", () => {
  it("resolves async route data and extends it with the payload", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          {
            prefix: "/users",
            data: { section: "users" },
            children: [
              {
                path: "/:id",
                component: UserDetail,
                data: async ({ params }) => ({ user: { id: params.id }, tab: 1 }),
              },
            ],
          },
        ],
      }),
    );
    await router.ready;

    router.push("/users/42", { tab: 3 });
    await flush();
    expect(router.getState().component).toBe(UserDetail);
    expect(router.getState().data).toEqual({
      section: "users",
      user: { id: "42" },
      tab: 3,
    });
  });

  it("merges group and route resolvers outermost-first, child keys winning", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          {
            data: () => ({ who: "group", group: true }),
            children: [
              { path: "/", component: Home, data: async () => ({ who: "route" }) },
            ],
          },
        ],
      }),
    );
    await router.ready;
    expect(router.getState().data).toEqual({ who: "route", group: true });
  });

  it("does not render until the resolver settles, and ready waits for it", async () => {
    let release: (value: Record<string, unknown>) => void = () => {};
    const router = trackRouter(
      createRouter({
        routes: [
          {
            path: "/",
            component: Home,
            data: () => new Promise((resolve) => (release = resolve)),
          },
        ],
      }),
    );
    await flush();
    expect(router.getState().component).toBeNull();

    release({ loaded: true });
    await router.ready;
    expect(router.getState().component).toBe(Home);
    expect(router.getState().data).toEqual({ loaded: true });
  });

  it("never runs the resolver when a guard rejects", async () => {
    const resolver = vi.fn(() => ({ secret: true }));
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          {
            path: "/admin",
            component: Admin,
            guards: [() => ({ deny: true })],
            data: resolver,
          },
        ],
      }),
    );
    await router.ready;

    router.push("/admin");
    await flush();
    expect(router.getState().error).toBe(403);
    expect(resolver).not.toHaveBeenCalled();
  });

  it("gives guards and resolvers the data known before resolving", async () => {
    let guardData: unknown = "not captured";
    let resolverData: unknown = "not captured";
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          {
            data: { section: "app" },
            children: [
              {
                path: "/dashboard",
                component: Dashboard,
                guards: [
                  (ctx) => {
                    guardData = ctx.data;
                    return true;
                  },
                ],
                data: (ctx) => {
                  resolverData = ctx.data;
                  return { fetched: true };
                },
              },
            ],
          },
        ],
      }),
    );
    await router.ready;

    router.push("/dashboard", { from: "nav" });
    await flush();
    expect(guardData).toEqual({ section: "app", from: "nav" });
    expect(resolverData).toEqual({ section: "app", from: "nav" });
    expect(router.getState().data).toEqual({
      section: "app",
      fetched: true,
      from: "nav",
    });
  });

  it("passes the resolved data to the meta function", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          {
            path: "/",
            component: Home,
            data: async () => ({ name: "Jane" }),
            meta: ({ data }) => ({ title: `${(data as { name: string }).name} | App` }),
          },
        ],
      }),
    );
    await router.ready;
    expect(router.getState().meta.title).toBe("Jane | App");
  });

  it("renders a 500 when the resolver throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("fetch failed");
    const router = trackRouter(
      createRouter({
        routes: [
          {
            path: "/",
            component: Home,
            data: async () => {
              throw failure;
            },
          },
        ],
      }),
    );
    await router.ready;
    expect(router.getState().error).toBe(500);
    expect(router.getState().component).toBeNull();
    expect(errorSpy).toHaveBeenCalledWith(failure);
    errorSpy.mockRestore();
  });

  it("drops a slow resolver's result when a newer navigation wins", async () => {
    let release: (value: Record<string, unknown>) => void = () => {};
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          {
            path: "/slow",
            component: Dashboard,
            data: () => new Promise((resolve) => (release = resolve)),
          },
        ],
      }),
    );
    await router.ready;

    router.push("/slow");
    await flush();
    router.push("/");
    await flush();
    release({ stale: true });
    await flush();
    expect(router.getState().path).toBe("/");
    expect(router.getState().data).toBeUndefined();
  });
});

describe("createRouter — setData (imperative)", () => {
  it("shallow-merges into the current data", async () => {
    window.history.replaceState(null, "", "/dashboard");
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/dashboard", component: Dashboard, data: { panel: "main", tab: 1 } },
        ],
      }),
    );
    await router.ready;

    router.setData({ tab: 2, extra: true });
    expect(router.getState().data).toEqual({ panel: "main", tab: 2, extra: true });
  });

  it("notifies subscribers", async () => {
    const router = trackRouter(
      createRouter({ routes: [{ path: "/", component: Home }] }),
    );
    await router.ready;
    const listener = vi.fn();
    router.subscribe(listener);

    router.setData({ x: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(router.getState().data).toEqual({ x: 1 });
  });

  it("replaces a non-object payload", async () => {
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/dashboard", component: Dashboard },
        ],
      }),
    );
    await router.ready;

    router.push("/dashboard", "raw");
    await flush();
    router.setData({ x: 1 });
    expect(router.getState().data).toEqual({ x: 1 });
  });

  it("does not mutate the declared route data and is cleared on navigation", async () => {
    const declared = { panel: "main" };
    window.history.replaceState(null, "", "/dashboard");
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/dashboard", component: Dashboard, data: declared },
        ],
      }),
    );
    await router.ready;

    router.setData({ panel: "sidebar" });
    expect(declared).toEqual({ panel: "main" });

    router.push("/");
    await flush();
    router.push("/dashboard");
    await flush();
    expect(router.getState().data).toEqual({ panel: "main" });
  });
});

describe("createRouter — redirect (post-login return)", () => {
  it("navigates to the URL from the default redirectUrl query param", async () => {
    window.history.replaceState({}, "", "/login?redirectUrl=%2Fdashboard");
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/login", component: Login },
          { path: "/dashboard", component: Dashboard },
        ],
      }),
    );
    await router.ready;
    router.redirect();
    await flush();
    expect(router.getState().path).toBe("/dashboard");
    expect(router.getState().component).toBe(Dashboard);
  });

  it("falls back to the supplied path when no redirectUrl param is present", async () => {
    window.history.replaceState({}, "", "/login");
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/login", component: Login },
          { path: "/dashboard", component: Dashboard },
        ],
      }),
    );
    await router.ready;
    router.redirect("/dashboard");
    await flush();
    expect(router.getState().path).toBe("/dashboard");
  });

  it("defaults the fallback to '/'", async () => {
    window.history.replaceState({}, "", "/login");
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/login", component: Login },
        ],
      }),
    );
    await router.ready;
    router.redirect();
    await flush();
    expect(router.getState().path).toBe("/");
  });

  it("rejects unsafe protocol-relative URLs (open-redirect prevention)", async () => {
    window.history.replaceState({}, "", "/login?redirectUrl=%2F%2Fevil.com%2F");
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/login", component: Login },
        ],
      }),
    );
    await router.ready;
    router.redirect("/safe");
    await flush();
    expect(router.getState().path).toBe("/safe");
  });

  it("rejects unsafe javascript: URLs", async () => {
    window.history.replaceState(
      {},
      "",
      "/login?redirectUrl=javascript%3Aalert(1)",
    );
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/", component: Home },
          { path: "/login", component: Login },
        ],
      }),
    );
    await router.ready;
    router.redirect("/safe");
    await flush();
    expect(router.getState().path).toBe("/safe");
  });

  it("uses the custom redirectParam name when configured", async () => {
    window.history.replaceState({}, "", "/login?next=%2Fdashboard");
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: () => ({ id: 1 }),
          loginPath: "/login",
          redirectParam: "next",
        },
        routes: [
          { path: "/login", component: Login },
          { path: "/dashboard", component: Dashboard },
        ],
      }),
    );
    await router.ready;
    router.redirect();
    await flush();
    expect(router.getState().path).toBe("/dashboard");
  });

  it("ignores the query when redirectParam is false and just uses the fallback", async () => {
    window.history.replaceState({}, "", "/login?redirectUrl=%2Fdashboard");
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: () => ({ id: 1 }),
          loginPath: "/login",
          redirectParam: false,
        },
        routes: [
          { path: "/login", component: Login },
          { path: "/dashboard", component: Dashboard },
          { path: "/home", component: Home },
        ],
      }),
    );
    await router.ready;
    router.redirect("/home");
    await flush();
    expect(router.getState().path).toBe("/home");
  });
});

describe("createRouter — auth redirect encodes intended URL", () => {
  it("encodes the intended URL when auth guard redirects to login", async () => {
    window.history.replaceState({}, "", "/dashboard?ref=email");
    const router = trackRouter(
      createRouter({
        auth: {
          currentUser: () => null,
          loginPath: "/login",
        },
        routes: [
          { path: "/login", component: Login },
          { path: "/dashboard", component: Dashboard, auth: true },
        ],
      }),
    );
    await router.ready;
    expect(router.getState().path).toBe("/login");
    expect(router.getState().query.redirectUrl).toBe("/dashboard?ref=email");
  });
});

describe("createRouter — relative navigation", () => {
  const Groups: ComponentType = () => null;
  const GroupDetail: ComponentType = () => null;
  const GroupEdit: ComponentType = () => null;

  const mirroredRoutes = [
    { path: "/app/iam/groups", component: Groups },
    { path: "/app/iam/groups/:id", component: GroupDetail },
    { path: "/app/iam/groups/:id/edit", component: GroupEdit },
    { path: "/admin/iam/groups", component: Groups },
    { path: "/admin/iam/groups/:id", component: GroupDetail },
    { path: "/admin/iam/groups/:id/edit", component: GroupEdit },
  ];

  it("push resolves a relative `to` against the current route", async () => {
    window.history.replaceState({}, "", "/app/iam/groups");
    const router = trackRouter(createRouter({ routes: mirroredRoutes }));
    await flush();

    router.push("g-sup");
    await flush();

    expect(window.location.pathname).toBe("/app/iam/groups/g-sup");
    expect(router.getState().path).toBe("/app/iam/groups/g-sup");
    expect(router.getState().component).toBe(GroupDetail);
    expect(router.getState().params).toEqual({ id: "g-sup" });
  });

  it("sends the same `to` to a different place under a different mount point", async () => {
    window.history.replaceState({}, "", "/admin/iam/groups");
    const router = trackRouter(createRouter({ routes: mirroredRoutes }));
    await flush();

    router.push("g-sup");
    await flush();

    expect(window.location.pathname).toBe("/admin/iam/groups/g-sup");
    expect(router.getState().component).toBe(GroupDetail);
  });

  it("keeps the browser URL and the matched route in agreement", async () => {
    window.history.replaceState({}, "", "/app/iam/groups/7");
    const router = trackRouter(createRouter({ routes: mirroredRoutes }));
    await flush();

    router.push("edit");
    await flush();

    expect(router.getState().path).toBe(window.location.pathname);
    expect(router.getState().component).toBe(GroupEdit);
  });

  it('walks up to the list with ".."', async () => {
    window.history.replaceState({}, "", "/app/iam/groups/7");
    const router = trackRouter(createRouter({ routes: mirroredRoutes }));
    await flush();

    router.push("..");
    await flush();

    expect(window.location.pathname).toBe("/app/iam/groups");
    expect(router.getState().component).toBe(Groups);
  });

  it("leaves an absolute `to` alone", async () => {
    window.history.replaceState({}, "", "/app/iam/groups/7");
    const router = trackRouter(createRouter({ routes: mirroredRoutes }));
    await flush();

    router.push("/admin/iam/groups");
    await flush();

    expect(window.location.pathname).toBe("/admin/iam/groups");
  });

  it("replace resolves relatively too", async () => {
    window.history.replaceState({}, "", "/app/iam/groups/7");
    const router = trackRouter(createRouter({ routes: mirroredRoutes }));
    await flush();

    router.replace("edit");
    await flush();

    expect(window.location.pathname).toBe("/app/iam/groups/7/edit");
  });

  it("keeps the path when the `to` is query-only", async () => {
    window.history.replaceState({}, "", "/app/iam/groups?a=1");
    const router = trackRouter(createRouter({ routes: mirroredRoutes }));
    await flush();

    router.push("?tab=members");
    await flush();

    expect(window.location.pathname).toBe("/app/iam/groups");
    expect(window.location.search).toBe("?tab=members");
    expect(router.getState().query).toEqual({ tab: "members" });
  });

  it("carries the navigation payload through a relative push", async () => {
    window.history.replaceState({}, "", "/app/iam/groups");
    const router = trackRouter(createRouter({ routes: mirroredRoutes }));
    await flush();

    router.push("g-sup", { from: "list" });
    await flush();

    expect(router.getState().data).toEqual({ from: "list" });
  });

  it("resolves against the rendered route, not a URL a pending guard is still on", async () => {
    window.history.replaceState({}, "", "/app/iam/groups");
    let release: () => void = () => {};
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slowGuard: Guard = async () => {
      await blocked;
      return true as const;
    };
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/app/iam/groups", component: Groups },
          { path: "/app/iam/groups/:id", component: GroupDetail, guards: [slowGuard] },
          { path: "/app/iam/groups/:id/edit", component: GroupEdit },
        ],
      }),
    );
    await flush();

    // The browser URL moves immediately; the route on screen does not until
    // the guard settles, and that route is what a relative `to` resolves from.
    router.push("7");
    await flush();
    expect(window.location.pathname).toBe("/app/iam/groups/7");
    expect(router.getState().path).toBe("/app/iam/groups");

    router.push("8");
    await flush();
    expect(window.location.pathname).toBe("/app/iam/groups/8");

    release();
    await flush();
  });

  it("reads a relative guard redirect as root-relative and warns", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    window.history.replaceState({}, "", "/app/iam/groups");
    const denying: Guard = () => ({ redirect: "login" });
    const router = trackRouter(
      createRouter({
        routes: [
          { path: "/app/iam/groups", component: Groups, guards: [denying] },
          { path: "/login", component: Login },
        ],
      }),
    );
    await flush();

    expect(window.location.pathname).toBe("/login");
    expect(router.getState().component).toBe(Login);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("must be absolute");
    warn.mockRestore();
  });
});
