import { Elysia } from "elysia";
import { html } from "@elysiajs/html";
import { adminRoutes } from "./admin";
import { assetRoutes } from "./assets";
import { RouteError } from "./auth";
import { loginRoutes } from "./loginpage";
import { mediaRoutes } from "./mediaRoutes";
import { projectRoutes } from "./projectselect";
import { workspaceRoutes } from "./workspace";

const app = new Elysia()
  .use(html())
  .onRequest(({ request, set, status }) => {
    set.headers["cache-control"] = "no-store";
    const site = request.headers.get("sec-fetch-site");
    if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
    if (site === "cross-site" || site === "same-site") {
      return status(403, { error: "Submit the request from StudentsPlangrid." });
    }
  })
  .onError(({ error, request, redirect, status }) => {
    if (error instanceof RouteError) {
      if (error.status === 401 && request.method === "GET" && request.headers.get("accept")?.includes("text/html")) {
        return redirect("/");
      }
      return status(error.status, { error: error.message });
    }
  })
  .use(assetRoutes)
  .use(loginRoutes)
  .use(adminRoutes)
  .use(projectRoutes)
  .use(workspaceRoutes)
  .use(mediaRoutes)
  .listen({ port: Number(process.env.PORT) || 3000, hostname: process.env.PLANGRID_HOST || "0.0.0.0" });

console.log(
  `Elysia running at http://${app.server?.hostname}:${app.server?.port}`
);
