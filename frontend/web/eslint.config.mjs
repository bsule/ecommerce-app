import tseslint from 'typescript-eslint'
import hooks from 'eslint-plugin-react-hooks'
import query from '@tanstack/eslint-plugin-query'
import router from '@tanstack/eslint-plugin-router'

export default tseslint.config(
  {
    ignores: [
      '.output/**',
      '.tanstack/**',
      '.nitro/**',
      'dist/**',
      'src/**/*.gen.ts',
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.tsx'],
    plugins: { 'react-hooks': hooks },
    rules: hooks.configs.recommended.rules,
  },
  ...query.configs['flat/recommended'],
  ...router.configs['flat/recommended'],
)
