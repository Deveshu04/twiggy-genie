import { resolveConfiguredProvider } from "@twiggy/agent";
import dotenv from "dotenv";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { HIGH_VALUE_CASE, loadDataset, runCases, summarize, type CaseResult, type EvalSummary } from "./runner.js";

const ROOT = resolve(import.meta.dirname, "../..");
const REPORT_PATH = resolve(ROOT, "evals/latest-report.json");
const README_PATH = resolve(ROOT, "README.md");
const README_BLOCK = /(<!-- eval-results:start -->)[\s\S]*(<!-- eval-results:end -->)/;

function toMarkdown(summary: EvalSummary, highValue: CaseResult): string {
  const rows: Array<[string, string]> = [
    ["Model", summary.model ?? "unknown"],
    ["Run on", summary.evaluatedAt.slice(0, 10)],
    ["Task success", `${summary.passed} of ${summary.intents} (${summary.taskSuccessRate}%)`],
    ["Constraint violations", String(summary.constraintViolations)],
    ["Average tool calls per intent", String(summary.averageToolCalls)],
    ["Average latency per turn", `${(summary.averageTurnLatencyMs / 1000).toFixed(1)} s`],
    ["Total tokens", summary.totalTokens.toLocaleString("en-IN")],
    ["Total cost", summary.totalCostUsd === null ? "unknown price" : `$${summary.totalCostUsd}`],
    ["Extra case: asks again above ₹2,000", highValue.passed ? "passed" : "failed"]
  ];
  return ["| Measure | Result |", "| --- | --- |", ...rows.map(([k, v]) => `| ${k} | ${v} |`)].join("\n");
}

async function main(): Promise<void> {
  dotenv.config({ path: resolve(ROOT, ".env") });
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== "--"),
    options: {
      limit: { type: "string", default: "40" },
      concurrency: { type: "string", default: "2" },
      "write-readme": { type: "boolean", default: false }
    }
  });
  if (!resolveConfiguredProvider()) {
    throw new Error("No language model is configured. Add an API key to .env (see .env.example).");
  }

  const limit = Math.max(1, Number(values.limit) || 40);
  const intents = [...loadDataset().intents.slice(0, limit), HIGH_VALUE_CASE];
  const results = await runCases(intents, {
    concurrency: Math.max(1, Number(values.concurrency) || 2),
    onResult: (result) => {
      const problems = [...result.violations, ...result.failures].join("; ");
      console.log(`${result.passed ? "pass" : "FAIL"}  ${result.id}  ${result.text}${problems ? `  (${problems})` : ""}`);
    }
  });
  const highValue = results.pop();
  if (!highValue) {
    throw new Error("No results were produced.");
  }

  const summary = summarize(results);
  const table = toMarkdown(summary, highValue);
  writeFileSync(REPORT_PATH, `${JSON.stringify({ summary, highValue, results }, null, 2)}\n`);
  console.log(`\n${table}\n\nFull transcripts: ${REPORT_PATH}`);
  if (values["write-readme"]) {
    const readme = readFileSync(README_PATH, "utf8");
    writeFileSync(README_PATH, readme.replace(README_BLOCK, `$1\n${table}\n$2`));
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
