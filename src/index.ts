/**
 * index.ts — The coding agent CLI
 *
 * This is the entry point. It creates an agent with coding tools and runs
 * an interactive loop where you type requests and the agent responds.
 *
 * Architecture is intentionally simple:
 *
 *   ┌─────────┐        ┌───────────┐        ┌─────────┐
 *   │  User   │ ─────▶ │   Agent   │ ─────▶ │  Tools  │
 *   │ (stdin) │ ◀───── │  (Strands)│ ◀───── │ (fs/sh) │
 *   └─────────┘        └───────────┘        └─────────┘
 *
 * The agent loop:
 *   1. Read user input from the terminal
 *   2. Send it to the agent (which calls the LLM)
 *   3. The LLM may call tools (read files, write files, run commands)
 *   4. The agent returns the final response
 *   5. Print the response and go back to step 1
 */

import { Agent, BedrockModel } from "@strands-agents/sdk";
import { createInterface } from "node:readline";
import * as fs from "node:fs";
import * as path from "node:path";
import { codingTools } from "./tools.js";

// ─── Configuration ─────────────────────────────────────────────────────────────
// Load settings from config.json. This tells us which AWS profile, region,
// and model to use. You can also override with environment variables.

interface Config {
  aws_profile: string;
  aws_region: string;
  model_id: string;
  max_tokens?: number;
  // thinking_budget_tokens: how many tokens the model can spend on internal
  // reasoning before it writes its response. Set to 0 to disable thinking.
  // Requires a model that supports extended thinking (Claude Sonnet 4+).
  thinking_budget_tokens?: number;
}

function loadConfig(): Config {
  const configPath = path.resolve("config.json");

  if (!fs.existsSync(configPath)) {
    console.error("Error: config.json not found. Copy config.json.example and fill in your settings.");
    process.exit(1);
  }

  const raw = fs.readFileSync(configPath, "utf-8");
  return JSON.parse(raw) as Config;
}

const config = loadConfig();

// Environment variables override config file values.
// This lets you switch profiles/regions without editing the file.
const awsProfile = process.env.AWS_PROFILE || config.aws_profile;
const awsRegion = process.env.AWS_REGION || config.aws_region;
const modelId = process.env.MODEL_ID || config.model_id;
const thinkingBudget = config.thinking_budget_tokens ?? 5000;

// Set AWS_PROFILE so the AWS SDK credential chain picks it up
process.env.AWS_PROFILE = awsProfile;

// ─── Thinking / Extended Reasoning ────────────────────────────────────────────
// Claude Sonnet 4+ supports "extended thinking" — the model reasons internally
// before writing its response. This produces better results on complex tasks.
//
// How it works in Strands:
//   There is no dedicated `thinking: true` flag on BedrockModel. Instead, the
//   thinking config is passed via `additionalRequestFields`, which Strands maps
//   directly to Bedrock's `additionalModelRequestFields` on every request.
//
// Two hard requirements from Anthropic when thinking is enabled:
//   1. temperature MUST be 1 (any other value is rejected by the API)
//   2. budget_tokens must be less than max_tokens
//
// Set thinking_budget_tokens to 0 in config.json to disable thinking entirely.

const thinkingEnabled = thinkingBudget > 0;

// Default max_tokens when thinking is enabled.
// Anthropic requires max_tokens > budget_tokens, so we can't leave it
// unset the way we can when thinking is off. We default to 16,000 which
// gives the model plenty of room to write large files or long responses
// after spending its thinking budget. Override with max_tokens in config.json.
const DEFAULT_MAX_TOKENS_WITH_THINKING = 16000;

// ─── Model Provider ────────────────────────────────────────────────────────────
// Configure the Bedrock model. This is the LLM that powers the agent.
// It uses your AWS credentials (via the profile) to call the Bedrock API.

const model = new BedrockModel({
  region: awsRegion,
  modelId: modelId,
  // When thinking is on: temperature must be exactly 1 (Anthropic requirement).
  // When thinking is off: use a sensible default of 0.3.
  temperature: thinkingEnabled ? 1 : 0.3,
  // When thinking is off: leave maxTokens unset so Bedrock uses the model's
  // own maximum. When thinking is on: we must provide a value greater than
  // budget_tokens — Anthropic rejects the request otherwise. We default to
  // 16,000 which leaves plenty of room after the thinking budget.
  maxTokens: config.max_tokens ?? (thinkingEnabled ? DEFAULT_MAX_TOKENS_WITH_THINKING : undefined),
  // Pass the thinking config through to Bedrock's additionalModelRequestFields.
  // Strands has no dedicated thinking option — this is the correct escape hatch.
  ...(thinkingEnabled && {
    additionalRequestFields: {
      thinking: {
        type: "enabled",
        budget_tokens: thinkingBudget,
      },
    },
  }),
});

// ─── System Prompt ─────────────────────────────────────────────────────────────
// This tells the AI how to behave. Keep it focused and concise.

const SYSTEM_PROMPT = `You are a coding assistant running in a terminal.
You help developers by reading, writing, and running code.

Guidelines:
- Read files before modifying them so you understand the current state.
- When writing code, write the complete file content.
- Use run_command to test your changes (run builds, tests, linters).
- Be concise in your explanations. Lead with actions, not caveats.
- If something is unclear, ask the user before guessing.

You have access to these tools:
- read_file: Read file contents
- write_file: Create or overwrite files
- list_directory: Explore the file tree
- run_command: Execute shell commands`;

// ─── Create the Agent ──────────────────────────────────────────────────────────
// This wires together the model, tools, and system prompt.
// We disable the built-in printer since we'll handle output ourselves.

const agent = new Agent({
  model,
  systemPrompt: SYSTEM_PROMPT,
  tools: codingTools,
  printer: false, // Disable built-in printer so we can show thinking
});

// ─── Interactive Loop ──────────────────────────────────────────────────────────
// A simple readline loop that sends each line of input to the agent.

async function main() {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  console.log("🔧 Code Harness — a simple coding agent");
  console.log(`   Model:    ${modelId}`);
  console.log(`   Region:   ${awsRegion}`);
  console.log(`   Profile:  ${awsProfile}`);
  console.log(`   Thinking: ${thinkingEnabled ? `enabled (budget: ${thinkingBudget} tokens)` : "disabled"}`);
  console.log("   Type your request and press Enter. Type 'exit' to quit.\n");

  // Helper to prompt and await a single line of input
  const askQuestion = (query: string): Promise<string> =>
    new Promise((resolve) => rl.question(query, resolve));

  // Main loop — simple while loop, no recursion
  while (true) {
    const input = await askQuestion("> ");
    const trimmed = input.trim();

    // Exit condition
    if (trimmed.toLowerCase() === "exit" || trimmed.toLowerCase() === "quit") {
      console.log("Goodbye!");
      rl.close();
      break;
    }

    // Skip empty input
    if (!trimmed) {
      continue;
    }

    try {
      console.log(); // Add newline before streaming output

      // Track whether we're currently inside a thinking (reasoning) block so
      // we can print a separator line when it ends and the response begins.
      let inThinkingBlock = false;

      for await (const event of agent.stream(trimmed)) {

        // ── Streaming delta events ──────────────────────────────────────────
        // These fire token-by-token as the model generates content. This is
        // what produces the real streaming effect in the terminal.

        if (event.type === "modelContentBlockDeltaEvent") {
          const { delta } = event;

          if (delta.type === "textDelta") {
            // Real-time text output — print each chunk as it arrives.
            if (inThinkingBlock) {
              // Thinking just ended; add a separator before the response.
              process.stdout.write("\n");
              inThinkingBlock = false;
            }
            process.stdout.write(delta.text);

          } else if (delta.type === "reasoningContentDelta" && delta.text) {
            // Real-time thinking output — shown in dim/italic gray.
            inThinkingBlock = true;
            process.stdout.write(`\x1b[2m\x1b[3m${delta.text}\x1b[0m`);
          }

        // ── Tool use start event ────────────────────────────────────────────
        // Fired when the model decides to call a tool (before it executes).
        // We print this immediately so the user can see what's happening.

        } else if (event.type === "modelContentBlockStartEvent") {
          const { start } = event;
          if (start?.type === "toolUseStart") {
            if (inThinkingBlock) {
              process.stdout.write("\n");
              inThinkingBlock = false;
            }
            // Tool name is known at start; the full input arrives via
            // toolUseInputDelta events and isn't shown here to avoid noise.
            process.stdout.write(`\n\x1b[36m[Using tool: ${start.name}]\x1b[0m\n`);
          }

        // ── Tool result event ───────────────────────────────────────────────
        // Emitted after a tool finishes executing. Only shown on error.

        } else if (event.type === "toolResultBlock") {
          if (event.status === "error") {
            console.log(`\x1b[31m[Tool error]\x1b[0m`);
          }
        }
      }

      // If the stream ended while still in a thinking block (edge case),
      // close it with a newline.
      if (inThinkingBlock) {
        process.stdout.write("\n");
      }

      console.log("\n"); // Add newline after streaming completes
    } catch (error: any) {
      console.error(`\nError: ${error.message}\n`);
    }
  }
}

main();
