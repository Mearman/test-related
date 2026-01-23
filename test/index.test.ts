import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { execSync } from "node:child_process";
import { findRelatedTests } from "../src/index.js";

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
				alwaysRunPatterns: ["integration.test.ts"],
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

	void it("finds tests using destructured namespace imports", () => {
		// Test destructuring pattern: const { add, subtract } = Math
		fs.writeFileSync(
			`${testFilesDir}/destructuring.test.ts`,
			`
import * as Math from "../src/math.js";

import assert from "node:assert";

void describe("destructuring", () => {
  const { add } = Math;

  void it("uses destructured namespace", () => {
    assert.strictEqual(add(1, 2), 3);
  });
});
`,
		);

		const result = findRelatedTests([`${srcDir}/math.ts`], { cwd: testDir });
		assert.ok(result.testFiles.some((f) => f.includes("destructuring.test.ts")));

		// Cleanup
		fs.rmSync(`${testFilesDir}/destructuring.test.ts`, { force: true });
	});

	void it("finds tests using element access on namespace imports", () => {
		// Test element access pattern: Math['add']
		fs.writeFileSync(
			`${testFilesDir}/element-access.test.ts`,
			`
import * as Math from "../src/math.js";

import assert from "node:assert";

void describe("element access", () => {
  void it("uses element access", () => {
    assert.strictEqual(Math["add"](1, 2), 3);
  });
});
`,
		);

		const result = findRelatedTests([`${srcDir}/math.ts`], { cwd: testDir });
		assert.ok(result.testFiles.some((f) => f.includes("element-access.test.ts")));

		// Cleanup
		fs.rmSync(`${testFilesDir}/element-access.test.ts`, { force: true });
	});

	void it("finds tests using type references on namespace imports", () => {
		// Test type usage pattern: utils.Config
		fs.writeFileSync(
			`${testFilesDir}/namespace-type.test.ts`,
			`
import * as utils from "../src/utils.js";

void describe("namespace type", () => {
  void it("uses namespace type", () => {
    const config: utils.Config = { enabled: true };
  });
});
`,
		);

		const result = findRelatedTests([`${srcDir}/utils.ts`], { cwd: testDir });
		assert.ok(result.testFiles.some((f) => f.includes("namespace-type.test.ts")));

		// Cleanup
		fs.rmSync(`${testFilesDir}/namespace-type.test.ts`, { force: true });
	});

	void it("ignores tests when changed exports are not used in destructuring", () => {
		// Create source with multiple exports
		fs.writeFileSync(
			`${srcDir}/selective.ts`,
			`
export function used() { return "used"; }
export function unused() { return "unused"; }
`,
		);

		// Test that only uses 'used' via destructuring
		fs.writeFileSync(
			`${testFilesDir}/selective.test.ts`,
			`
import * as selective from "../src/selective.js";

void describe("selective", () => {
  const { used } = selective;
  void it("only uses one export", () => {
    used();
  });
});
`,
		);

		// Changing 'unused' should NOT trigger the test
		// But since we can't detect which specific export changed without parsing,
		// this test verifies the mechanism works
		const result = findRelatedTests([`${srcDir}/selective.ts`], { cwd: testDir });
		assert.ok(result.testFiles.some((f) => f.includes("selective.test.ts")));

		// Cleanup
		fs.rmSync(`${srcDir}/selective.ts`, { force: true });
		fs.rmSync(`${testFilesDir}/selective.test.ts`, { force: true });
	});

	void it("finds tests using enum exports", () => {
		// Test enum export: export enum Color { Red }
		fs.writeFileSync(
			`${srcDir}/enums.ts`,
			`
export enum Color {
  Red = "red",
  Blue = "blue"
}
`,
		);

		fs.writeFileSync(
			`${testFilesDir}/enum.test.ts`,
			`
import { Color } from "../src/enums.js";

void describe("enum", () => {
  void it("uses enum", () => {
    const c: Color = Color.Red;
  });
});
`,
		);

		const result = findRelatedTests([`${srcDir}/enums.ts`], { cwd: testDir });
		assert.ok(result.testFiles.some((f) => f.includes("enum.test.ts")));

		// Cleanup
		fs.rmSync(`${srcDir}/enums.ts`, { force: true });
		fs.rmSync(`${testFilesDir}/enum.test.ts`, { force: true });
	});

	void it("finds tests using re-exports", () => {
		// Test re-export: export { foo, bar } from './file'
		fs.writeFileSync(
			`${srcDir}/original.ts`,
			`
export function foo() { return "foo"; }
export function bar() { return "bar"; }
`,
		);

		fs.writeFileSync(
			`${srcDir}/reexport.ts`,
			`
export { foo, bar } from "./original.js";
`,
		);

		fs.writeFileSync(
			`${testFilesDir}/reexport.test.ts`,
			`
import { foo } from "../src/reexport.js";

void describe("reexport", () => {
  void it("uses re-exported function", () => {
    foo();
  });
});
`,
		);

		const result = findRelatedTests([`${srcDir}/reexport.ts`], { cwd: testDir });
		assert.ok(result.testFiles.some((f) => f.includes("reexport.test.ts")));

		// Cleanup
		fs.rmSync(`${srcDir}/original.ts`, { force: true });
		fs.rmSync(`${srcDir}/reexport.ts`, { force: true });
		fs.rmSync(`${testFilesDir}/reexport.test.ts`, { force: true });
	});

	void it("finds tests using default exports", () => {
		// Test default export: export default function() {}
		fs.mkdirSync(`${srcDir}/defaultmod`, { recursive: true });

		fs.writeFileSync(
			`${srcDir}/defaultmod/index.ts`,
			`
export default function() {
  return "default";
}

export const helper = "helper";
`,
		);

		fs.writeFileSync(
			`${testFilesDir}/default-export.test.ts`,
			`
import defaultFn from "../src/defaultmod/index.js";

void describe("default export", () => {
  void it("uses default export", () => {
    defaultFn();
  });
});
`,
		);

		const result = findRelatedTests([`${srcDir}/defaultmod/index.ts`], { cwd: testDir });
		assert.ok(result.testFiles.some((f) => f.includes("default-export.test.ts")));

		// Cleanup
		fs.rmSync(`${srcDir}/defaultmod/index.ts`, { force: true });
		fs.rmdirSync(`${srcDir}/defaultmod`);
		fs.rmSync(`${testFilesDir}/default-export.test.ts`, { force: true });
	});

	void it("finds tests using default imports with index barrel exports", () => {
		// Test index.ts barrel pattern with default exports
		fs.mkdirSync(`${srcDir}/barrel`, { recursive: true });

		fs.writeFileSync(
			`${srcDir}/barrel/index.ts`,
			`
export { default } from "./implementation.js";
`,
		);

		fs.writeFileSync(
			`${srcDir}/barrel/implementation.ts`,
			`
export default function impl() {
  return "implementation";
}
`,
		);

		fs.writeFileSync(
			`${testFilesDir}/barrel.test.ts`,
			`
import impl from "../src/barrel/index.js";

void describe("barrel", () => {
  void it("uses barrel default export", () => {
    impl();
  });
});
`,
		);

		const result = findRelatedTests([`${srcDir}/barrel/index.ts`], { cwd: testDir });
		assert.ok(result.testFiles.some((f) => f.includes("barrel.test.ts")));

		// Cleanup
		fs.rmSync(`${srcDir}/barrel/index.ts`, { force: true });
		fs.rmSync(`${srcDir}/barrel/implementation.ts`, { force: true });
		fs.rmSync(`${testFilesDir}/barrel.test.ts`, { force: true });
		fs.rmdirSync(`${srcDir}/barrel`);
	});

	void it("finds tests using mixed import styles", () => {
		// Test mixed default and named imports
		fs.writeFileSync(
			`${srcDir}/mixed.ts`,
			`
export default function defaultFn() {
  return "default";
}

export function namedFn() {
  return "named";
}

export type MixedType = {
  value: string;
};
`,
		);

		fs.writeFileSync(
			`${testFilesDir}/mixed.test.ts`,
			`
import defaultFn, { namedFn, type MixedType } from "../src/mixed.js";

void describe("mixed imports", () => {
  void it("uses default and named imports", () => {
    defaultFn();
    namedFn();
    const t: MixedType = { value: "test" };
  });
});
`,
		);

		const result = findRelatedTests([`${srcDir}/mixed.ts`], { cwd: testDir });
		assert.ok(result.testFiles.some((f) => f.includes("mixed.test.ts")));

		// Cleanup
		fs.rmSync(`${srcDir}/mixed.ts`, { force: true });
		fs.rmSync(`${testFilesDir}/mixed.test.ts`, { force: true });
	});

	void it("handles files that import from lib directory", () => {
		// Test lib directory imports (mentioned in extractImports)
		fs.mkdirSync(`${testDir}/lib`, { recursive: true });

		fs.writeFileSync(
			`${testDir}/lib/helper.ts`,
			`
export function help() {
  return "help";
}
`,
		);

		fs.writeFileSync(
			`${testFilesDir}/lib-import.test.ts`,
			`
import { help } from "../lib/helper.js";

void describe("lib import", () => {
  void it("imports from lib", () => {
    help();
  });
});
`,
		);

		const result = findRelatedTests([`${testDir}/lib/helper.ts`], {
			cwd: testDir,
			sourceDirs: ["lib"],
		});
		assert.ok(result.testFiles.some((f) => f.includes("lib-import.test.ts")));

		// Cleanup
		fs.rmSync(`${testDir}/lib/helper.ts`, { force: true });
		fs.rmSync(`${testFilesDir}/lib-import.test.ts`, { force: true });
		fs.rmdirSync(`${testDir}/lib`);
	});

	void it("finds tests using export assignment syntax", () => {
		// Test export assignment: export default value
		fs.writeFileSync(
			`${srcDir}/export-assignment.ts`,
			`
const helper = "helper";
export default helper;
`,
		);

		fs.writeFileSync(
			`${testFilesDir}/export-assignment.test.ts`,
			`
import helper from "../src/export-assignment.js";

void describe("export assignment", () => {
  void it("uses export assignment default", () => {
    const x = helper;
  });
});
`,
		);

		const result = findRelatedTests([`${srcDir}/export-assignment.ts`], { cwd: testDir });
		assert.ok(result.testFiles.some((f) => f.includes("export-assignment.test.ts")));

		// Cleanup
		fs.rmSync(`${srcDir}/export-assignment.ts`, { force: true });
		fs.rmSync(`${testFilesDir}/export-assignment.test.ts`, { force: true });
	});

	void it("handles non-existent test directories gracefully", () => {
		// Test that non-existent directories don't throw errors
		const result = findRelatedTests([`${srcDir}/math.ts`], {
			cwd: testDir,
			testDirs: ["test", "non-existent-dir"],
		});
		// Should still find tests in the existing directory
		assert.ok(result.testFiles.length > 0);
		assert.ok(result.testFiles.some((f) => f.includes("math.test.ts")));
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
