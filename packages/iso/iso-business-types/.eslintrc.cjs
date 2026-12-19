module.exports = {
  env: {
    node: true,
    es2021: true,
  },
  extends: ["eslint:recommended", "prettier"],
  parser: "@babel/eslint-parser",
  parserOptions: {
    requireConfigFile: false,
    ecmaVersion: "latest",
    sourceType: "module",
    babelOptions: {
      babelrc: false,
      configFile: false,
      plugins: ["@babel/plugin-syntax-import-attributes"],
    },
  },
  rules: {
    // Add server-specific rules here
    "no-unused-vars": ["error", { "argsIgnorePattern": "^_" }],
  },
};
