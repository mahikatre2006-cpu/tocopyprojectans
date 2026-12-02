// Lists every route the app really answers (shared by the route audit and the documentation test).

const MOUNTS = ["/api", "/api/auth", "/api/boards", "/api/health", "/api/users"].sort(
  (a, b) => a.length - b.length,
);

/** Every { method, path } the app answers, including routers mounted under a prefix. */
export function listRoutes(app) {
  const found = [];
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) {
          const path = `${prefix}${layer.route.path}`.replace(/\/$/, "") || "/";
          found.push({ method: method.toUpperCase(), path });
        }
      } else if (layer.name === "router") {
        // Express 5 does not keep a router's mount path; find it among the known mounts.
        const mount = MOUNTS.find((candidate) => layer.matchers[0](candidate));
        walk(layer.handle.stack, `${prefix}${mount ?? ""}`);
      }
    }
  };
  walk(app.router.stack, "");
  return found;
}
