import { defineConfig } from 'eslint/config'
import tseslint from '@electron-toolkit/eslint-config-ts'
import eslintConfigPrettier from '@electron-toolkit/eslint-config-prettier'
import eslintReact from '@eslint-react/eslint-plugin'
import eslintPluginReactHooks from 'eslint-plugin-react-hooks'
import eslintPluginReactRefresh from 'eslint-plugin-react-refresh'

export default defineConfig(
  { ignores: ['**/node_modules', '**/dist', '**/out'] },
  tseslint.configs.recommended,
  {
    // React rules (ESLint React, which supports ESLint 10; eslint-plugin-react doesn't yet).
    files: ['**/*.{ts,tsx}'],
    extends: [eslintReact.configs['recommended-typescript']]
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': eslintPluginReactHooks,
      'react-refresh': eslintPluginReactRefresh
    },
    rules: {
      ...eslintPluginReactHooks.configs.recommended.rules,
      ...eslintPluginReactRefresh.configs.vite.rules
    }
  },
  {
    // Vendored single-file affectUI components keep upstream source intact.
    files: ['src/renderer/src/components/ui/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@eslint-react/hooks-extra/no-direct-set-state-in-use-effect': 'off',
      '@eslint-react/no-array-index-key': 'off',
      '@eslint-react/naming-convention-ref-name': 'off',
      '@eslint-react/purity': 'off',
      '@eslint-react/set-state-in-effect': 'off',
      '@eslint-react/use-state': 'off',
      'no-useless-assignment': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-refresh/only-export-components': 'off'
    }
  },
  {
    // The agent core stays host-agnostic: no Electron, no app code. Depend on a port instead.
    files: ['src/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'electron', message: 'src/core must not depend on Electron. Use a port.' }
          ],
          patterns: [
            {
              group: ['electron/*', '@electron-toolkit/*'],
              message: 'src/core must not depend on Electron. Use a port.'
            },
            {
              group: ['**/main', '**/main/**', '**/preload', '**/preload/**', '**/renderer/**'],
              message: 'src/core must not import app code. Depend on a port instead.'
            }
          ]
        }
      ]
    }
  },
  eslintConfigPrettier
)
