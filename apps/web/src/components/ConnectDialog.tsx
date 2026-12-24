"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Dialog } from "./ui";

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-quiet"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {copied ? "Copied" : label}
    </button>
  );
}

export function ConnectDialog({ token, onClose }: { token: string; onClose: () => void }) {
  const url = `${window.location.origin}/mcp`;
  const authorization = `Bearer ${token}`;
  const cursor = JSON.stringify(
    { mcpServers: { twiggy: { url, headers: { Authorization: authorization } } } },
    null,
    2
  );
  const claude = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          command: "npx",
          args: ["-y", "mcp-remote", url, "--header", "Authorization:${TWIGGY_AUTH}"],
          env: { TWIGGY_AUTH: authorization }
        }
      }
    },
    null,
    2
  );
  return (
    <Dialog title="Use Twiggy in another assistant" onClose={onClose}>
      <div className="space-y-5">
        <p>
          Order from Claude, Cursor or any app that supports MCP. Your diet, allergies and order
          confirmation work the same way there.
        </p>
        <section>
          <h3 className="text-lg">Claude Desktop</h3>
          <p className="mb-2 text-muted">Paste into claude_desktop_config.json, then restart Claude.</p>
          <CopyButton text={claude} label="Copy Claude config" />
        </section>
        <section>
          <h3 className="text-lg">Cursor</h3>
          <p className="mb-2 text-muted">Paste into ~/.cursor/mcp.json.</p>
          <CopyButton text={cursor} label="Copy Cursor config" />
        </section>
        <section>
          <h3 className="text-lg">Anything else</h3>
          <p className="mb-2 break-all text-muted">Streamable HTTP server at {url}</p>
          <CopyButton text={token} label="Copy access token" />
        </section>
        <p className="border-t border-line pt-4 text-[15px] text-muted">
          The token signs in as you for 7 days. Anyone who has it can order from your account, so
          don&apos;t share it.
        </p>
      </div>
    </Dialog>
  );
}
