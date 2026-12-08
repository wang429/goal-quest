import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../App.vue'

describe('App feedback links', () => {
  beforeEach(() => {
    const values = new Map<string, string>()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        clear: () => values.clear(),
        getItem: (key: string) => values.get(key) ?? null,
        removeItem: (key: string) => values.delete(key),
        setItem: (key: string, value: string) => values.set(key, value),
      },
    })
  })

  it('prefills bug reports with the current app version and build', () => {
    const wrapper = mount(App)
    const href = wrapper.get('a[href*="/issues/new"]').attributes('href')

    if (!href) throw new Error('Expected a bug report link.')

    const url = new URL(href)
    const title = url.searchParams.get('title') ?? ''

    expect(url.searchParams.get('template')).toBe('bug_report.yml')
    expect(title).toContain(`v${__APP_VERSION__}`)
    expect(title).toContain(
      __BUILD_NUMBER__ === 'local'
        ? 'Local build'
        : `Build #${__BUILD_NUMBER__} · ${__BUILD_COMMIT__}`,
    )
  })
})
