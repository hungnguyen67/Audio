import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

/**
 * The app has two views and no nested layouts, so routing is a match table over `history` rather
 * than a router library: `:name` captures one segment, the first match wins, anything else lands on
 * the library with the address bar rewritten.
 */
const RouterContext = createContext(null);
const HOME = "/library";

function match(pathname, routes) {
  const segments = pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  for (const route of routes) {
    const pattern = route.path.split("/").filter(Boolean);
    if (pattern.length !== segments.length) continue;
    const params = {};
    const hit = pattern.every((part, index) =>
      part.startsWith(":")
        ? ((params[part.slice(1)] = segments[index]), true)
        : part === segments[index],
    );
    if (hit) return { view: route.view, params };
  }
  return null;
}

export function RouterProvider({ routes, children }) {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((to, { replace = false } = {}) => {
    if (to !== window.location.pathname) {
      window.history[replace ? "replaceState" : "pushState"](null, "", to);
      setPathname(to);
    }
  }, []);

  const found = match(pathname, routes);

  // An address the table does not know (a stale link, "/" itself) belongs on the library
  useEffect(() => {
    if (!found) navigate(HOME, { replace: true });
  }, [found, navigate]);

  const value = useMemo(
    () => ({ pathname, params: found?.params ?? {}, view: found?.view ?? routes[0].view, navigate }),
    [pathname, found, navigate, routes],
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter() {
  const context = useContext(RouterContext);
  if (!context) throw new Error("useRouter must be used inside RouterProvider");
  return context;
}

export const useParams = () => useRouter().params;

/** An anchor that routes in place; modifier clicks and new tabs stay the browser's business. */
export function Link({ to, onClick, ...rest }) {
  const { navigate } = useRouter();
  return (
    <a
      href={to}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) {
          return;
        }
        event.preventDefault();
        navigate(to);
      }}
      {...rest}
    />
  );
}
