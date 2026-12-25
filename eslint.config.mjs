import globals from "globals"
import importPlugin from "eslint-plugin-import-x"
import js from "@eslint/js"
import prettier from "eslint-config-prettier"
import promise from "eslint-plugin-promise"
import react from "eslint-plugin-react"
import reactCompiler from "eslint-plugin-react-compiler"
import reactHooks from "eslint-plugin-react-hooks"
import reactRefresh from "eslint-plugin-react-refresh"
import unicorn from "eslint-plugin-unicorn"

export default [
  {
    ignores: ["build", "dev-dist", "native/www", "native/android", "native/ios", "archive"],
  },
  js.configs.recommended,
  unicorn.configs.recommended,
  prettier,
  {
    files: ["**/*.{js,jsx}"],
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
        projectService: true,
      },
    },
    plugins: {
      import: importPlugin,
      promise,
      react,
      "react-compiler": reactCompiler,
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      curly: ["error", "all"],
      "no-unused-vars": "off",
      "operator-assignment": "error",
      "prefer-destructuring": [
        "error",
        {
          VariableDeclarator: {
            array: false,
            object: true,
          },
        },
      ],
      "prefer-template": "error",

      // Import rules
      "import/extensions": [
        "error",
        "never",
        {
          css: "always",
          json: "always",
        },
      ],
      "import/no-anonymous-default-export": "error",
      "import/no-cycle": "error",
      "import/no-duplicates": "error",
      "import/no-relative-parent-imports": "error",
      "import/no-self-import": "error",
      "import/no-useless-path-segments": ["error", { noUselessIndex: true }],
      "import/order": [
        "error",
        {
          alphabetize: {
            caseInsensitive: true,
            order: "asc",
          },
          groups: [
            "builtin",
            "external",
            "internal",
            "parent",
            "sibling",
            "index",
            "object",
            "type",
          ],
          named: true,
          "newlines-between": "always",
        },
      ],
      "import/prefer-default-export": "warn",

      // Promise rules
      "promise/always-return": "error",
      "promise/catch-or-return": "error",
      "promise/no-nesting": "error",
      "promise/no-return-wrap": "error",
      "promise/param-names": "error",

      // React rules
      ...react.configs.recommended.rules,
      ...react.configs["jsx-runtime"].rules,
      ...reactHooks.configs.recommended.rules,
      "react-compiler/react-compiler": "error",
      "react/jsx-no-target-blank": "off",
      "react/jsx-sort-props": [
        "error",
        {
          callbacksLast: true,
          reservedFirst: true,
          shorthandFirst: true,
          multiline: "last",
        },
      ],
      "react/no-unused-state": "warn",
      "react/prop-types": "off",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],

      // unicorn rules
      "unicorn/no-null": "off",
      "unicorn/prevent-abbreviations": "off",
    },
    settings: {
      react: { version: "detect" },
    },
  },
  {
    files: ["src/**/*.jsx"],
    rules: {
      "unicorn/filename-case": ["error", { case: "pascalCase", checkDirectories: false }],
    },
  },
  {
    // Audit P2: no source file grows past 700 lines (all lines counted). Tests are
    // exempt; the files that were already above 700 when the rule landed keep their
    // current size as their own limit, listed explicitly below, so they cannot grow.
    files: ["src/**/*.{js,jsx}"],
    ignores: ["src/**/*.test.js", "src/**/*.test.jsx"],
    rules: {
      "max-lines": ["error", { max: 700 }],
    },
  },
  {
    files: ["src/utils/entry-presentation.js"],
    rules: {
      "max-lines": ["error", { max: 1389 }],
    },
  },
  {
    files: ["src/utils/auth-apikey.js"],
    rules: {
      "max-lines": ["error", { max: 1195 }],
    },
  },
  {
    files: ["src/components/Sidebar/Sidebar.jsx"],
    rules: {
      "max-lines": ["error", { max: 959 }],
    },
  },
  {
    files: ["src/utils/settings-search-catalog.js"],
    rules: {
      "max-lines": ["error", { max: 777 }],
    },
  },
  {
    files: ["src/utils/story-headline-match.js"],
    rules: {
      "max-lines": ["error", { max: 843 }],
    },
  },
  {
    files: ["src/components/MorningEdition/MorningEdition.jsx"],
    rules: {
      "max-lines": ["error", { max: 835 }],
    },
  },
  {
    files: ["src/components/Settings/FeedList.jsx"],
    rules: {
      "max-lines": ["error", { max: 832 }],
    },
  },
  {
    files: ["src/components/Home/HomeEditorial.jsx"],
    rules: {
      "max-lines": ["error", { max: 766 }],
    },
  },
  {
    files: ["src/components/Content/FooterPanel.jsx"],
    rules: {
      "max-lines": ["error", { max: 798 }],
    },
  },
  {
    files: ["src/components/Article/ArticleEntry.jsx"],
    rules: {
      "max-lines": ["error", { max: 717 }],
    },
  },
  {
    files: ["src/utils/feed-triage/triage.js"],
    rules: {
      "max-lines": ["error", { max: 707 }],
    },
  },
  {
    // `pnpm types:check` only says something about types that are really stated.
    files: ["src/**/*.{js,jsx}"],
    rules: {
      "no-warning-comments": [
        "error",
        { terms: ["@ts-nocheck", "@ts-ignore", "{any}"], location: "anywhere" },
      ],
    },
  },
  {
    // These read the language and the clock from outside React: called while rendering, a compiled
    // component keeps their first answer for ever.
    files: ["src/components/**/*.jsx", "src/pages/**/*.jsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/utils/date",
              importNames: [
                "formatDayTime",
                "formatLocalizedDate",
                "formatSectionDate",
                "formatShortDate",
                "generateCompactRelativeTime",
                "generateReadableDate",
                "generateReadingTime",
                "generateRelativeTime",
              ],
              message: "Use @/hooks/useDateLabels or @/components/ui/TimeLabel.",
            },
            {
              name: "dayjs",
              message: "Its locale is the language: format in @/utils/date, read by useDateLabels.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/components/Article/ArticleTOC.jsx", "src/main.jsx", "src/routes.jsx"],
    rules: {
      "unicorn/filename-case": "off",
    },
  },
  {
    files: ["src/hooks/**/*.js", "src/store/**/*.js"],
    rules: {
      "unicorn/filename-case": ["error", { case: "camelCase", checkDirectories: false }],
    },
  },
  {
    // html-react-parser nodes expose array children, not browser DOM traversal APIs.
    files: [
      "src/components/Article/ArticleHtmlOptions.jsx",
      "src/components/Article/ImageOverlayButton.jsx",
    ],
    rules: {
      "unicorn/better-dom-traversing": "off",
    },
  },
  {
    files: [
      "scripts/**/*.js",
      "e2e/**/*.js",
      "playwright.config.js",
      "ops/**/*.js",
      "research/**/*.js",
      "tests/aux/**/*.js",
    ],
    languageOptions: { globals: globals.node },
    rules: {
      "import/extensions": "off",
    },
  },
  {
    // Auxiliary suites, ops tests and research harnesses live outside the product tree and import
    // the shared synthetic fixtures, Vite config and production helpers from the repository root.
    files: ["ops/**/*.js", "research/**/*.js", "tests/aux/**/*.{js,mjs}"],
    rules: {
      "import/no-relative-parent-imports": "off",
    },
  },
  {
    // Playwright fixtures receive a `use` callback that is not a React hook.
    files: ["e2e/**/*.js"],
    rules: {
      "react-hooks/rules-of-hooks": "off",
    },
  },
]
