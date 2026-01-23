import * as ts from "typescript";
import { readFileSync, readdirSync, statSync } from "node:fs";
import * as path from "node:path";

interface ImportInfo {
	modulePath: string;
	namedImports: Set<string>;
	hasDefaultImport: boolean;
	hasNamespaceImport: boolean;
	namespaceAccess: Map<string, Set<string>>;
}

interface UsageInfo {
	testFile: string;
	usedExports: Set<string>;
	usesNamespace: boolean;
}

export interface Options {
	/** Working directory (defaults to process.cwd()) */
	cwd?: string;
	/** Test directory patterns (defaults to ["test", "src"]) */
	testDirs?: string[];
	/** Source directory patterns (defaults to ["src"]) */
	sourceDirs?: string[];
	/** Always run tests matching this pattern when source files change */
	alwaysRunPatterns?: string[];
}

export interface Result {
	testFiles: string[];
	skipped: boolean;
	reason?: string;
}

/**
 * Find test files related to changed source files using AST analysis
 */
export function findRelatedTests(changedFiles: string[], options: Options = {}): Result {
	const cwd = options.cwd ?? process.cwd();
	const testDirs = options.testDirs ?? ["test", "src"];
	const sourceDirs = options.sourceDirs ?? ["src"];
	const alwaysRunPatterns = options.alwaysRunPatterns ?? ["*.integration.test.ts", "*.e2e.test.ts"];

	if (changedFiles.length === 0) {
		return { testFiles: [], skipped: true, reason: "No changed files provided" };
	}

	const allTestFiles = findTestFilesInDirs(cwd, testDirs);
	const sourceToTestMap = buildSourceToTestMap(cwd, allTestFiles);
	const relevantTests = new Set<string>();

	const hasSourceChanges = changedFiles.some((f) => {
		const relative = path.relative(cwd, f);
		return sourceDirs.some((dir) => relative.startsWith(dir + "/"));
	});

	for (const changedFile of changedFiles) {
		const relative = path.relative(cwd, changedFile);

		// If a test file changed directly, run it
		if (changedFile.endsWith(".test.ts") || changedFile.endsWith(".test.js")) {
			relevantTests.add(relative);
			continue;
		}

		// For source files, find tests that use their exports
		const isSourceFile = sourceDirs.some((dir) => relative.startsWith(dir + "/"));
		if (!isSourceFile) continue;

		const usages = sourceToTestMap.get(relative);
		if (usages) {
			const sourceExports = getExports(changedFile);

			for (const usage of usages) {
				if (usage.usesNamespace) {
					relevantTests.add(usage.testFile);
					continue;
				}

				for (const usedExport of usage.usedExports) {
					if (sourceExports.has(usedExport)) {
						relevantTests.add(usage.testFile);
						break;
					}
				}
			}
		}
	}

	// Always run integration tests when source files change
	if (hasSourceChanges) {
		for (const testFile of allTestFiles) {
			if (matchesAnyPattern(testFile, alwaysRunPatterns)) {
				relevantTests.add(path.relative(cwd, path.join(cwd, testFile)));
			}
		}
	}

	return {
		testFiles: Array.from(relevantTests),
		skipped: false,
	};
}

function matchesAnyPattern(filePath: string, patterns: string[]): boolean {
	return patterns.some((pattern) => {
		const regex = new RegExp("^" + pattern.replace(/\*/g, ".*").replace(/\?/g, ".") + "$");
		return regex.test(path.basename(filePath));
	});
}

function findTestFilesInDirs(cwd: string, dirs: string[]): string[] {
	const files: string[] = [];

	for (const dir of dirs) {
		const dirPath = path.join(cwd, dir);
		try {
			files.push(...findTestFiles(dirPath, dir));
		} catch {
			// Directory might not exist, skip it
		}
	}

	return files;
}

function findTestFiles(dir: string, base = ""): string[] {
	const files: string[] = [];

	for (const entry of readdirSync(dir)) {
		const fullPath = path.join(dir, entry);
		const relativePath = path.join(base, entry);
		const stat = statSync(fullPath);

		if (stat.isDirectory()) {
			files.push(...findTestFiles(fullPath, relativePath));
		} else if (entry.endsWith(".test.ts") || entry.endsWith(".test.js")) {
			files.push(relativePath);
		}
	}

	return files;
}

function extractImports(filePath: string): Map<string, ImportInfo> {
	const content = readFileSync(filePath, "utf-8");
	const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true);

	const imports = new Map<string, ImportInfo>();
	const namespaceAliases = new Map<string, string>();

	function visit(node: ts.Node): void {
		if (ts.isImportDeclaration(node)) {
			const moduleSpecifier = node.moduleSpecifier;
			if (ts.isStringLiteral(moduleSpecifier)) {
				const rawPath = moduleSpecifier.text;

				if (rawPath.includes("src/") || rawPath.includes("lib/") || rawPath.includes(".")) {
					const modulePath = rawPath
						.replace(/^\.\.?\//, "")
						.replace(/\.js$/, "")
						.replace(/\.ts$/, "");

					let info = imports.get(modulePath);
					if (!info) {
						info = {
							modulePath,
							namedImports: new Set(),
							hasDefaultImport: false,
							hasNamespaceImport: false,
							namespaceAccess: new Map(),
						};
						imports.set(modulePath, info);
					}

					if (node.importClause) {
						if (node.importClause.name) {
							info.hasDefaultImport = true;
						}

						if (node.importClause.namedBindings) {
							const bindings = node.importClause.namedBindings;

							if (ts.isNamedImports(bindings)) {
								for (const element of bindings.elements) {
									info.namedImports.add(element.name.text);
								}
							} else if (ts.isNamespaceImport(bindings)) {
								info.hasNamespaceImport = true;
								const alias = bindings.name.text;
								namespaceAliases.set(alias, modulePath);
							}
						}
					}
				}
			}
		}

		// Track namespace property access: utils.methodName
		if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
			const alias = node.expression.text;
			const property = node.name.text;

			const modulePath = namespaceAliases.get(alias);
			if (modulePath) {
				const info = imports.get(modulePath);
				if (info) {
					let accessSet = info.namespaceAccess.get(alias);
					if (!accessSet) {
						accessSet = new Set();
						info.namespaceAccess.set(alias, accessSet);
					}
					accessSet.add(property);
				}
			}
		}

		// Track namespace element access: utils['methodName']
		if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression)) {
			const alias = node.expression.text;
			const modulePath = namespaceAliases.get(alias);
			if (modulePath) {
				const info = imports.get(modulePath);
				if (info && ts.isStringLiteral(node.argumentExpression)) {
					let accessSet = info.namespaceAccess.get(alias);
					if (!accessSet) {
						accessSet = new Set();
						info.namespaceAccess.set(alias, accessSet);
					}
					accessSet.add(node.argumentExpression.text);
				}
			}
		}

		// Track destructuring from namespace imports: const { add, sub } = utils
		if (
			ts.isVariableDeclaration(node) &&
			ts.isObjectBindingPattern(node.name) &&
			node.initializer &&
			ts.isIdentifier(node.initializer)
		) {
			const alias = node.initializer.text;
			const modulePath = namespaceAliases.get(alias);
			if (modulePath) {
				const info = imports.get(modulePath);
				if (info) {
					let accessSet = info.namespaceAccess.get(alias);
					if (!accessSet) {
						accessSet = new Set();
						info.namespaceAccess.set(alias, accessSet);
					}
					// Track all destructured properties
					for (const element of node.name.elements) {
						if (ts.isBindingElement(element) && ts.isIdentifier(element.name)) {
							accessSet.add(element.name.text);
						}
					}
				}
			}
		}

		// Track type references on namespace imports: utils.MyType
		if (ts.isTypeReferenceNode(node) && ts.isQualifiedName(node.typeName)) {
			const left = node.typeName.left;
			const right = node.typeName.right;
			if (ts.isIdentifier(left) && ts.isIdentifier(right)) {
				const alias = left.text;
				const typeName = right.text;
				const modulePath = namespaceAliases.get(alias);
				if (modulePath) {
					const info = imports.get(modulePath);
					if (info) {
						let accessSet = info.namespaceAccess.get(alias);
						if (!accessSet) {
							accessSet = new Set();
							info.namespaceAccess.set(alias, accessSet);
						}
						accessSet.add(typeName);
					}
				}
			}
		}

		ts.forEachChild(node, visit);
	}

	visit(sourceFile);
	return imports;
}

function getExports(filePath: string): Set<string> {
	const content = readFileSync(filePath, "utf-8");
	const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true);

	const exports = new Set<string>();

	function visit(node: ts.Node): void {
		if (
			(ts.isFunctionDeclaration(node) ||
				ts.isClassDeclaration(node) ||
				ts.isVariableStatement(node)) &&
			hasExportModifier(node)
		) {
			if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) {
				if (node.name) {
					exports.add(node.name.text);
				} else {
					// Anonymous export: export default function() {}
					exports.add("default");
				}
			} else if (ts.isVariableStatement(node)) {
				for (const decl of node.declarationList.declarations) {
					if (ts.isIdentifier(decl.name)) {
						exports.add(decl.name.text);
					}
				}
			}
		}

		if (
			(ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) &&
			hasExportModifier(node)
		) {
			exports.add(node.name.text);
		}

		if (ts.isEnumDeclaration(node) && hasExportModifier(node)) {
			exports.add(node.name.text);
		}

		if (ts.isExportDeclaration(node)) {
			if (node.exportClause && ts.isNamedExports(node.exportClause)) {
				for (const element of node.exportClause.elements) {
					exports.add(element.name.text);
				}
			}
		}

		if (ts.isExportAssignment(node)) {
			exports.add("default");
		}

		ts.forEachChild(node, visit);
	}

	visit(sourceFile);
	return exports;
}

function hasExportModifier(
	node:
		| ts.FunctionDeclaration
		| ts.ClassDeclaration
		| ts.VariableStatement
		| ts.TypeAliasDeclaration
		| ts.InterfaceDeclaration
		| ts.EnumDeclaration,
): boolean {
	return node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false;
}

function buildSourceToTestMap(cwd: string, testFiles: string[]): Map<string, UsageInfo[]> {
	const map = new Map<string, UsageInfo[]>();

	for (const testFile of testFiles) {
		const testPath = path.join(cwd, testFile);
		const imports = extractImports(testPath);

		for (const [modulePath, importInfo] of imports) {
			// Try both .ts and .js extensions
			for (const ext of [".ts", ".js"]) {
				const sourceFile = `${modulePath}${ext}`;

				let sourceList = map.get(sourceFile);
				if (!sourceList) {
					sourceList = [];
					map.set(sourceFile, sourceList);
				}

				const usedExports = new Set<string>();

				for (const name of importInfo.namedImports) {
					usedExports.add(name);
				}

				if (importInfo.hasDefaultImport) {
					usedExports.add("default");
				}

				const usesNamespace = importInfo.hasNamespaceImport;

				for (const properties of importInfo.namespaceAccess.values()) {
					for (const prop of properties) {
						usedExports.add(prop);
					}
				}

				sourceList.push({
					testFile,
					usedExports,
					usesNamespace,
				});
			}

			// Also check for index.ts
			const indexFile = path.join(modulePath, "index.ts");
			let indexList = map.get(indexFile);
			if (!indexList) {
				indexList = [];
				map.set(indexFile, indexList);
			}

			const usedExports = new Set<string>();
			for (const name of importInfo.namedImports) {
				usedExports.add(name);
			}
			if (importInfo.hasDefaultImport) {
				usedExports.add("default");
			}

			indexList.push({
				testFile,
				usedExports,
				usesNamespace: importInfo.hasNamespaceImport,
			});
		}
	}

	return map;
}
