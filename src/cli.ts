#!/usr/bin/env node
import { execSync } from "node:child_process";
import { findRelatedTests } from "./index.js";

// Parse args: support --runner <cmd>, --cwd <path>, and file paths
const args = process.argv.slice(2);
const files: string[] = [];
let testRunner: string | undefined = undefined;
let cwd: string | undefined = undefined;

for (let i = 0; i < args.length; i++) {
	const arg = args[i];
	if (!arg) continue;
	if (arg === "--runner" || arg === "-r") {
		const nextArg = args[++i];
		if (nextArg) testRunner = nextArg;
	} else if (arg === "--cwd") {
		const nextArg = args[++i];
		if (nextArg) cwd = nextArg;
	} else if (!arg.startsWith("-")) {
		files.push(arg);
	}
}

const result = findRelatedTests(files, cwd ? { cwd } : {});

if (result.skipped) {
	console.log(result.reason ?? "No tests to run");
	process.exit(0);
}

if (result.testFiles.length === 0) {
	console.log("No relevant tests found for changed files");
	process.exit(0);
}

console.log(
	`Running ${result.testFiles.length} relevant test${result.testFiles.length === 1 ? "" : "s"}...`,
);

const runner = testRunner ?? "node --test";
const testPaths = result.testFiles.map((t) => `"${t}"`).join(" ");

try {
	execSync(`${runner} ${testPaths}`, {
		stdio: "inherit",
		cwd: cwd ?? process.cwd(),
	});
	process.exit(0);
} catch {
	process.exit(1);
}
