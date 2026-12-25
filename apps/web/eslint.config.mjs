import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  { ignores: [".next/**", "next-env.d.ts", "public/**", "playwright-report/**", "test-results/**"] },
  ...nextVitals,
  ...nextTypescript,
  {
    // Written for the React Compiler, which this app doesn't use yet.
    rules: { "react-hooks/set-state-in-effect": "off", "react-hooks/refs": "off" },
  },
];

export default config;
