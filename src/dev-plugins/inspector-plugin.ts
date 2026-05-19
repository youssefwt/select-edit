import type { Plugin, ViteDevServer } from "vite"
import { createFilter } from "vite"
import type { IncomingMessage, ServerResponse } from "node:http"
import { readFileSync } from "node:fs"
import inspectorBabelPlugin from "./babel-inspector-transform"
import { applyUpdate } from "./file-updater"
import type { UpdatePayload } from "../inspector/types"

export function inspectorPlugin(): Plugin {
  const filter = createFilter([/\.[jt]sx$/], [/node_modules/])

  return {
    name: "vite-plugin-inspector",
    apply: "serve",
    enforce: "pre",

    async transform(code, id) {
      // Strip query params before filtering
      const [filepath] = id.split("?")

      if (!filter(filepath)) return null

      const babel = await import("@babel/core")

      const result = await babel.transformAsync(code, {
        filename: filepath,
        sourceFileName: filepath,
        retainLines: true,
        plugins: [inspectorBabelPlugin],
        parserOpts: { plugins: ["jsx", "typescript"] },
        generatorOpts: { retainLines: true },
        sourceMaps: "inline",
        babelrc: false,
        configFile: false,
      })

      if (!result || result.code == null) return null

      return { code: result.code, map: result.map ?? null }
    },

    configureServer(server: ViteDevServer) {
      const root = server.config.root

      // GET /api/inspector/file?path=...
      server.middlewares.use(
        "/api/inspector/file",
        (req: IncomingMessage, res: ServerResponse) => {
          res.setHeader("Content-Type", "application/json")

          try {
            const url = new URL(req.url ?? "", "http://localhost")
            const filePath = url.searchParams.get("path") ?? ""

            if (!filePath) {
              res.statusCode = 400
              res.end(JSON.stringify({ error: "Missing path query parameter" }))
              return
            }

            if (!filePath.startsWith(root)) {
              res.statusCode = 403
              res.end(
                JSON.stringify({
                  error: "Access denied: path is outside project root",
                })
              )
              return
            }

            const content = readFileSync(filePath, "utf8")
            res.statusCode = 200
            res.end(JSON.stringify({ content }))
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err)
            res.statusCode = 500
            res.end(JSON.stringify({ error: message }))
          }
        }
      )

      // POST /api/inspector/update
      server.middlewares.use(
        "/api/inspector/update",
        (req: IncomingMessage, res: ServerResponse) => {
          res.setHeader("Content-Type", "application/json")

          if (req.method !== "POST") {
            res.statusCode = 405
            res.end(JSON.stringify({ error: "Method not allowed" }))
            return
          }

          const chunks: Buffer[] = []

          req.on("data", (chunk: Buffer) => {
            chunks.push(chunk)
          })

          req.on("end", () => {
            void (async () => {
              try {
                const body = Buffer.concat(chunks).toString("utf8")
                const payload = JSON.parse(body) as UpdatePayload

                if (!payload.sourceFile.startsWith(root)) {
                  res.statusCode = 403
                  res.end(
                    JSON.stringify({
                      error: "Access denied: path is outside project root",
                    })
                  )
                  return
                }

                await applyUpdate({
                  sourceFile: payload.sourceFile,
                  inspectorId: payload.inspectorId,
                  newClassName: payload.newClassName,
                  newText: payload.newText,
                })

                res.statusCode = 200
                res.end(JSON.stringify({ ok: true }))
              } catch (err) {
                const message = err instanceof Error ? err.message : String(err)
                res.statusCode = 500
                res.end(JSON.stringify({ error: message }))
              }
            })()
          })

          req.on("error", (err: Error) => {
            res.statusCode = 500
            res.end(JSON.stringify({ error: err.message }))
          })
        }
      )
    },
  }
}
