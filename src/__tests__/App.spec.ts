import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it } from 'vitest'
import { makeQuest } from '../domain/__tests__/questFixtures'
import { saveQuests } from '../services/questStorage'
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

  it('opens an existing quest for editing and saves changes', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'quest-1', title: 'Old title', status: 'active' }),
    ])
    const wrapper = mount(App)

    await wrapper.get('[aria-label="Edit Old title"]').trigger('click')
    expect(wrapper.get('.create-panel h2').text()).toBe('Edit quest')
    expect((wrapper.get('#quest-title').element as HTMLInputElement).value).toBe('Old title')

    await wrapper.get('#quest-title').setValue('New title')
    await wrapper.get('.quest-form').trigger('submit')

    expect(wrapper.get('article h3').text()).toBe('New title')
    expect(JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0]).toMatchObject({
      id: 'quest-1',
      title: 'New title',
      status: 'active',
    })
  })

  it('asks whether to promote or remove subquests before deleting an archived quest', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'parent', title: 'Parent', status: 'archived' }),
      makeQuest({ id: 'child', title: 'Child', parentId: 'parent' }),
      makeQuest({ id: 'dependent', prerequisiteIds: ['parent'] }),
    ])
    const wrapper = mount(App, { attachTo: document.body })

    await wrapper.get('[aria-label="Permanently delete Parent"]').trigger('click')
    await nextTick()
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.element.contains(document.activeElement)).toBe(true)
    expect(dialog.text()).toContain('Promote subquests')
    expect(dialog.text()).toContain('Delete subquests too')
    expect(dialog.text()).toContain('Permanently delete 1 subquest.')

    await dialog.get('input[value="promote"]').setValue()
    await dialog.get('form').trigger('submit')

    const savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'parent')).toBeUndefined()
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'child')?.parentId).toBeNull()
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'dependent')?.prerequisiteIds).toEqual([])
    wrapper.unmount()
  })

  it('can delete an archived quest and all its nested subquests from the dialog', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'parent', title: 'Parent', status: 'archived' }),
      makeQuest({ id: 'child', title: 'Child', parentId: 'parent' }),
      makeQuest({ id: 'grandchild', title: 'Grandchild', parentId: 'child' }),
      makeQuest({ id: 'dependent', prerequisiteIds: ['parent', 'child'] }),
    ])
    const wrapper = mount(App)

    await wrapper.get('[aria-label="Permanently delete Parent"]').trigger('click')
    const dialog = wrapper.get('[role="dialog"]')
    await dialog.get('input[value="cascade"]').setValue()
    await dialog.get('form').trigger('submit')

    const savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.map((quest: { id: string }) => quest.id)).toEqual(['dependent'])
    expect(savedQuests[0]?.prerequisiteIds).toEqual([])
  })
})
