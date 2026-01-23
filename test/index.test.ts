import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { execSync } from "node:child_process";
import { findRelatedTests } from "../src/index.js";

function isExecException(
	error: unknown,
): error is { status: number; stderr?: string; stdout?: string } {
	return (
		typeof error === "object" &&
		error !== null &&
		"status" in error &&
		typeof error.status === "number" &&
		("stderr" in error ? typeof error.stderr === "string" || error.stderr === undefined : true)
	);
}

// Create temporary test structure
const testDir = "test/_fixtures_";
const srcDir = `${testDir}/src`;
const testFilesDir = `${testDir}/test`;

function createTestStructure() {
	// Create directories
	fs.mkdirSync(srcDir, { recursive: true });
	fs.mkdirSync(testFilesDir, { recursive: true });

	// Create source files
	fs.writeFileSync(
		`${srcDir}/math.ts`,
		`
export function add(a: number, b: number): number {
  return a + b;
}

export function subtract(a: number, b: number): number {
  return a - b;
}

export const PI = 3.14159;
`,
	);

	fs.writeFileSync(
		`${srcDir}/utils.ts`,
		`
export function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export type Config = {
  enabled: boolean;
};

export interface Logger {
  log(message: string): void;
}
`,
	);

	fs.writeFileSync(
		`${srcDir}/unused.ts`,
		`
export function nobodyUsesThis(): string {
  return "unused";
}
`,
	);

	// Create test files
	fs.writeFileSync(
		`${testFilesDir}/math.test.ts`,
		`
import { add } from "../src/math.js";

import assert from "node:assert";

void describe("math", () => {
  void it("adds numbers", () => {
    assert.strictEqual(add(2, 3), 5);
  });
});
`,
	);

	fs.writeFileSync(
		`${testFilesDir}/utils.test.ts`,
		`
import { capitalize, type Config } from "../src/utils.js";

import assert from "node:assert";

void describe("utils", () => {
  void it("capitalizes strings", () => {
    assert.strictEqual(capitalize("hello"), "Hello");
  });

  void it("has config type", () => {
    const config: Config = { enabled: true };
    assert.strictEqual(config.enabled, true);
  });
});
`,
	);

	// Integration test
	fs.writeFileSync(
		`${testFilesDir}/integration.test.ts`,
		`
import { add } from "../src/math.js";
import { capitalize } from "../src/utils.js";

import assert from "node:assert";

void describe("integration", () => {
  void it("combines utilities", () => {
    assert.strictEqual(add(1, 2), 3);
    assert.strictEqual(capitalize("test"), "Test");
  });
});
`,
	);
}

function cleanupTestStructure() {
	fs.rmSync(testDir, { recursive: true, force: true });
}

void describe("findRelatedTests", () => {
	before(() => {
		createTestStructure();
	});

	after(() => {
		cleanupTestStructure();
	});

	void it("returns skipped with no files", () => {
		const result = findRelatedTests([], { cwd: testDir });
		assert.strictEqual(result.skipped, true);
		assert.strictEqual(result.reason, "No changed files provided");
		assert.strictEqual(result.testFiles.length, 0);
	});

	void it("returns empty when no relevant tests found", () => {
		const result = findRelatedTests([`${srcDir}/unused.ts`], { cwd: testDir });
		assert.strictEqual(result.skipped, false);
		assert.strictEqual(result.testFiles.length, 0);
	});

	void it("finds tests that import changed exports", () => {
		const result = findRelatedTests([`${srcDir}/math.ts`], { cwd: testDir });
		assert.strictEqual(result.skipped, false);
		assert.ok(result.testFiles.length > 0);
		assert.ok(result.testFiles.some((f) => f.includes("math.test.ts")));
	});

	void it("finds tests for type/interface changes", () => {
		const result = findRelatedTests([`${srcDir}/utils.ts`], { cwd: testDir });
		assert.strictEqual(result.skipped, false);
		assert.ok(result.testFiles.some((f) => f.includes("utils.test.ts")));
	});

	void it("runs test directly when test file is changed", () => {
		const result = findRelatedTests([`${testFilesDir}/math.test.ts`], { cwd: testDir });
		assert.strictEqual(result.skipped, false);
		assert.ok(result.testFiles.some((f) => f.includes("math.test.ts")));
	});

	void it("includes alwaysRunPatterns when source changes", () => {
		const result = findRelatedTests(
			[`${srcDir}/math.ts`],
			{
				cwd: testDir,
				alwaysRunPatterns: ["*.integration.test.ts"],
			},
		);
		assert.ok(result.testFiles.some((f) => f.includes("integration.test.ts")));
	});

	void it("supports custom testDirs and sourceDirs", () => {
		const result = findRelatedTests([`${srcDir}/math.ts`], {
			cwd: testDir,
			testDirs: ["test"],
			sourceDirs: ["src"],
		});
		assert.strictEqual(result.skipped, false);
		assert.ok(result.testFiles.length > 0);
	});

	void it("handles multiple changed files", () => {
		const result = findRelatedTests(
			[`${srcDir}/math.ts`, `${srcDir}/utils.ts`],
			{ cwd: testDir },
		);
		assert.strictEqual(result.skipped, false);
		assert.ok(
			result.testFiles.some((f) => f.includes("math.test.ts")) ||
				result.testFiles.some((f) => f.includes("utils.test.ts")),
		);
	});

	void it("ignores changes to non-source files", () => {
		const result = findRelatedTests(["README.md", "package.json"], {
			cwd: testDir,
			sourceDirs: ["src"],
		});
		// No relevant tests for non-source files
		assert.strictEqual(result.testFiles.length, 0);
	});

	void it("finds tests using namespace imports", () => {
		// Create a file with namespace import test
		fs.writeFileSync(
			`${testFilesDir}/namespace.test.ts`,
			`
import * as Math from "../src/math.js";

import assert from "node:assert";

void describe("namespace import", () => {
  void it("uses namespace", () => {
    assert.strictEqual(Math.add(1, 2), 3);
  });
});
`,
		);

		const result = findRelatedTests([`${srcDir}/math.ts`], { cwd: testDir });
		assert.ok(result.testFiles.some((f) => f.includes("namespace.test.ts")));

		// Cleanup
		fs.rmSync(`${testFilesDir}/namespace.test.ts`, { force: true });
	});
});

void describe("CLI", () => {
	void it("exits with code 0 when no changed files", () => {
		const result = execSync("node dist/cli.js", {
			encoding: "utf8",
			stdio: "pipe",
		});
		assert.ok(result.includes("No changed files provided") || result.includes("No tests"));
	});

	void it("outputs message when no relevant tests found", () => {
		// Create a temp source file with no tests
		fs.writeFileSync("src/_temp_no_tests_.ts", "export const foo = 'bar';");

		try {
			const result = execSync("node dist/cli.js src/_temp_no_tests_.ts", {
				encoding: "utf8",
				stdio: "pipe",
			});
			assert.ok(result.includes("No relevant tests found"));
		} finally {
			fs.rmSync("src/_temp_no_tests_.ts", { force: true });
		}
	});

	void it("supports --cwd option", () => {
		createTestStructure();

		try {
			const result = execSync(`node dist/cli.js --cwd ${testDir} ${srcDir}/math.ts`, {
				encoding: "utf8",
				stdio: "pipe",
			});
			// Should find and attempt to run tests (will fail since tests use node:test syntax)
			assert.ok(result.includes("Running") || result.includes("test"));
		} finally {
			cleanupTestStructure();
		}
	});

	void it("supports --runner option", () => {
		createTestStructure();

		try {
			const result = execSync(
				`node dist/cli.js --cwd ${testDir} --runner "echo" ${srcDir}/math.ts`,
				{
					encoding: "utf8",
					stdio: "pipe",
				},
			);
			assert.ok(result.includes("Running"));
		} finally {
			cleanupTestStructure();
		}
	});

	void it("supports -r short flag for runner", () => {
		createTestStructure();

		try {
			const result = execSync(
				`node dist/cli.js --cwd ${testDir} -r "echo" ${srcDir}/math.ts`,
				{
					encoding: "utf8",
					stdio: "pipe",
				},
			);
			assert.ok(result.includes("Running"));
		} finally {
			cleanupTestStructure();
		}
	});
});
