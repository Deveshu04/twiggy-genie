import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { TwiggyStore } from "@twiggy/db";
import { Router, type NextFunction, type Request, type Response } from "express";
import { createTwiggyMcpServer, type McpServerHooks } from "./server.js";

export interface McpRouterOptions {
  store: TwiggyStore;
  verifyBearerToken: (token: string) => Promise<string | null>;
  hooks?: McpServerHooks;
}

interface AuthenticatedMcpRequest extends Request {
  mcpUserId?: string;
}

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match?.[1]?.trim() || null;
}

export function createMcpRouter(options: McpRouterOptions): Router {
  const router = Router();

  const authenticate = async (
    req: AuthenticatedMcpRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const userId = token ? await options.verifyBearerToken(token) : null;
      const user = userId ? await options.store.getUserById(userId) : null;
      if (!user) {
        res.setHeader("WWW-Authenticate", "Bearer");
        res.status(401).json({
          jsonrpc: "2.0",
          error: {
            code: -32001,
            message: token
              ? "Invalid or expired bearer token."
              : "Missing Authorization: Bearer <token> header."
          },
          id: null
        });
        return;
      }
      req.mcpUserId = user.id;
      next();
    } catch (error) {
      next(error);
    }
  };

  router.post("/", authenticate, async (req: AuthenticatedMcpRequest, res: Response) => {
    const userId = req.mcpUserId;
    if (!userId) {
      res.status(401).end();
      return;
    }

    const accept = req.headers.accept ?? "";
    if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
      req.headers.accept = "application/json, text/event-stream";
    }

    const server = createTwiggyMcpServer(options.store, userId, options.hooks);
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true
    });

    res.on("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("[twiggy-mcp] Transport error:", error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: {
            code: -32603,
            message: "Internal server error"
          },
          id: null
        });
      }
    }
  });

  const methodNotAllowed = (_req: Request, res: Response): void => {
    res.setHeader("Allow", "POST");
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "This server is stateless. Use POST /mcp." },
      id: null
    });
  };
  router.get("/", methodNotAllowed);
  router.delete("/", methodNotAllowed);

  return router;
}
