import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import vueDevTools from 'vite-plugin-vue-devtools'

const { version: appVersion } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string }
const buildNumber = process.env.GITHUB_RUN_NUMBER ?? 'local'
const commitSha = process.env.APP_BUILD_COMMIT ?? process.env.GITHUB_SHA?.slice(0, 7) ?? 'local'
const buildChannel = process.env.APP_BUILD_CHANNEL ?? 'latest'

// https://vite.dev/config/
export default defineConfig({
  base: process.env.APP_BASE_PATH ?? (process.env.GITHUB_ACTIONS === 'true' ? '/goal-quest/' : '/'),
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __BUILD_NUMBER__: JSON.stringify(buildNumber),
    __BUILD_COMMIT__: JSON.stringify(commitSha),
    __BUILD_CHANNEL__: JSON.stringify(buildChannel),
  },
  plugins: [vue(), vueJsx(), vueDevTools()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
