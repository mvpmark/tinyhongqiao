import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

function serveSnapshots(): Plugin {
  const dir = path.resolve(__dirname, "snapshots");
  return {
    name: "serve-snapshots",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith("/snapshots/")) return next();
        const rel = decodeURIComponent(req.url.slice("/snapshots/".length).split("?")[0]);
        const file = path.resolve(dir, rel);
        if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [serveSnapshots()],
});
