// OLA D baseline: catch real bugs, not style (prettier owns formatting).
// `eslint-config-prettier` stays last so it wins every stylistic conflict.
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: ['.output/', '.wxt/', 'node_modules/', 'dist/', 'pnpm-lock.yaml'],
  },
  ...tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  prettier,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': 'warn',
      'react-hooks/rules-of-hooks': 'error',
    },
  },
);
