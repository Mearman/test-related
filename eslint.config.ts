import eslint from "@eslint/js";
import markdown from "@eslint/markdown";
import jsonc from "eslint-plugin-jsonc";
import jsoncParser from "jsonc-eslint-parser";
import tseslint from "typescript-eslint";
import prettierRecommended from "eslint-config-prettier";
import prettierPlugin from "eslint-plugin-prettier";

export default [
	// Base JavaScript/TypeScript rules (scoped to JS/TS files only)
	{
		files: ["**/*.{js,ts,tsx}"],
		...eslint.configs.recommended,
	},

	// TypeScript files - base language options (parserOptions.project for type-aware rules)
	{
		files: ["**/*.ts", "**/*.tsx"],
		languageOptions: {
			globals: {
				process: "readonly",
				Buffer: "readonly",
				__dirname: "readonly",
				__filename: "readonly",
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ["commitlint.config.ts", "eslint.config.ts", "test/index.test.ts"],
					tsconfigRootDir: import.meta.dirname,
				},
			},
		},
	},

	// TypeScript files - strict type-checked rules
	...tseslint.configs.strictTypeChecked.map((config) => ({
		...config,
		files: ["**/*.ts", "**/*.tsx"],
	})),

	// TypeScript files - stylistic type-checked rules
	...tseslint.configs.stylisticTypeChecked.map((config) => ({
		...config,
		files: ["**/*.ts", "**/*.tsx"],
	})),

	// TypeScript files - custom rule overrides
	{
		files: ["**/*.ts", "**/*.tsx"],
		rules: {
			indent: ["error", "tab"],
			quotes: ["error", "double", { avoidEscape: true }],
			"@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
		},
	},

	// Markdown files
	...markdown.configs.recommended,

	// JSON/JSONC files (manual config to avoid markdown conflicts)
	{
		files: ["**/*.json", "**/*.jsonc"],
		languageOptions: {
			parser: jsoncParser,
		},
		plugins: {
			jsonc,
		},
		rules: {
			"jsonc/comma-dangle": "error",
			"jsonc/no-bigint-literals": "error",
			"jsonc/no-binary-expression": "error",
			"jsonc/no-binary-numeric-literals": "error",
			"jsonc/no-comments": "error",
			"jsonc/no-dupe-keys": "error",
			"jsonc/no-escape-sequence-in-identifier": "error",
			"jsonc/no-floating-decimal": "error",
			"jsonc/no-hexadecimal-numeric-literals": "error",
			"jsonc/no-infinity": "error",
			"jsonc/no-multi-str": "error",
			"jsonc/no-nan": "error",
			"jsonc/no-number-props": "error",
			"jsonc/no-numeric-separators": "error",
			"jsonc/no-octal-numeric-literals": "error",
			"jsonc/no-octal": "error",
			"jsonc/no-parenthesized": "error",
			"jsonc/no-plus-sign": "error",
			"jsonc/no-regexp-literals": "error",
			"jsonc/no-sparse-arrays": "error",
			"jsonc/no-template-literals": "error",
			"jsonc/no-undefined-value": "error",
			"jsonc/no-unicode-codepoint-escapes": "error",
			"jsonc/no-useless-escape": "error",
			"jsonc/quote-props": "error",
			"jsonc/quotes": "error",
			"jsonc/space-unary-ops": "error",
			"jsonc/valid-json-number": "error",
		},
	},

	// Prettier integration (must be last to override conflicting rules)
	prettierRecommended,
	{
		files: ["**/*.{ts,js,json,md}"],
		plugins: {
			prettier: prettierPlugin,
		},
		rules: {
			"prettier/prettier": [
				"error",
				{
					useTabs: true,
					tabWidth: 2,
					singleQuote: false,
					trailingComma: "all",
					printWidth: 100,
				},
			],
		},
	},
];
