/**
 * tools.ts — Coding tools for the agent
 *
 * These are the "hands" of our coding agent. Each tool is a simple function
 * the AI can call to interact with the filesystem and run commands.
 *
 * We use the Strands `tool()` helper which takes:
 *   - name: what the AI sees in its tool list
 *   - description: helps the AI decide when to use it
 *   - inputSchema: a Zod schema defining the expected inputs
 *   - callback: the function that runs when the AI calls the tool
 */

import { tool } from "@strands-agents/sdk";
import { z } from "zod";
import * as fs from "node:fs";
import * as path from "node:path";
import { execSync } from "node:child_process";

// ─── Tool 1: Read a file ───────────────────────────────────────────────────────
// The most basic operation — let the agent see file contents.

export const readFile = tool({
  name: "read_file",
  description: "Read the contents of a file at the given path. Returns the file text.",
  inputSchema: z.object({
    filePath: z.string().describe("Path to the file to read (relative or absolute)"),
  }),
  callback: (input) => {
    const resolved = path.resolve(input.filePath);

    if (!fs.existsSync(resolved)) {
      return `Error: File not found: ${resolved}`;
    }

    const content = fs.readFileSync(resolved, "utf-8");
    return content;
  },
});

// ─── Tool 2: Write a file ──────────────────────────────────────────────────────
// Create or overwrite a file. The agent uses this to write code.

export const writeFile = tool({
  name: "write_file",
  description:
    "Write content to a file. Creates the file (and parent directories) if they don't exist, or overwrites if they do.",
  inputSchema: z.object({
    filePath: z.string().describe("Path to the file to write"),
    content: z.string().describe("The full content to write to the file"),
  }),
  callback: (input) => {
    const resolved = path.resolve(input.filePath);

    // Ensure parent directories exist
    const dir = path.dirname(resolved);
    fs.mkdirSync(dir, { recursive: true });

    fs.writeFileSync(resolved, input.content, "utf-8");
    return `Successfully wrote ${input.content.length} characters to ${input.filePath}`;
  },
});

// ─── Tool 3: List directory ────────────────────────────────────────────────────
// Let the agent explore the project structure.

export const listDirectory = tool({
  name: "list_directory",
  description: "List files and directories at the given path. Returns names with a trailing / for directories.",
  inputSchema: z.object({
    dirPath: z.string().describe("Path to the directory to list").default("."),
  }),
  callback: (input) => {
    const resolved = path.resolve(input.dirPath);

    if (!fs.existsSync(resolved)) {
      return `Error: Directory not found: ${resolved}`;
    }

    const entries = fs.readdirSync(resolved, { withFileTypes: true });
    const lines = entries.map((entry) =>
      entry.isDirectory() ? `${entry.name}/` : entry.name
    );

    return lines.join("\n") || "(empty directory)";
  },
});

// ─── Tool 4: Run a shell command ───────────────────────────────────────────────
// Let the agent run commands (e.g. install packages, run tests, compile code).

export const runCommand = tool({
  name: "run_command",
  description:
    "Execute a shell command and return its output. Use for running tests, installing packages, compiling, etc. Times out after 30 seconds.",
  inputSchema: z.object({
    command: z.string().describe("The shell command to execute"),
  }),
  callback: (input) => {
    try {
      const output = execSync(input.command, {
        encoding: "utf-8",
        timeout: 30_000,
        maxBuffer: 1024 * 1024, // 1MB output limit
      });
      return output || "(command completed with no output)";
    } catch (error: any) {
      // Return both stdout and stderr so the agent can see what went wrong
      const stdout = error.stdout || "";
      const stderr = error.stderr || "";
      return `Command failed (exit code ${error.status}):\n${stdout}\n${stderr}`.trim();
    }
  },
});

// ─── Export all tools as an array ──────────────────────────────────────────────
// This makes it easy to pass them all to the Agent constructor.

export const codingTools = [readFile, writeFile, listDirectory, runCommand];
