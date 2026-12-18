---
"@galalem/react-router": patch
---

Expose the matched route's pattern as `pattern` on `RouterState`, `useRouter()` and `RouteContext`.

`pattern` is the full pattern of the route that matched, with group prefixes joined in: `/admin/users/:id` for `/admin/users/42`. Unlike `path` it carries no param values, so it can name a page for analytics, logging or per-route metrics without leaking entity ids. It is `null` on a 404 and before the initial navigation settles. A route that a guard rejects, or whose data function throws, keeps its pattern. Guards and `meta` functions receive it on `RouteContext`.

`RouteContext` gains a required field, so code that builds a context object by hand, such as a guard unit test, needs to add `pattern`.
