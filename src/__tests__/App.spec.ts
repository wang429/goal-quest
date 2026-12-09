import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it } from 'vitest'
import { makeQuest } from '../domain/__tests__/questFixtures'
import { saveQuests } from '../services/questStorage'
import App from '../App.vue'

describe('App feedback links', () => {
  beforeEach(() => {
    const values = new Map<string, string>()
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute('open', '')
      },
    })
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute('open')
        this.dispatchEvent(new Event('close'))
      },
    })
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

  it('shows the app version and build channel in the footer', () => {
    const wrapper = mount(App)

    expect(wrapper.get('.build-info').text()).toBe(`v${__APP_VERSION__} · ${__BUILD_CHANNEL__}`)
  })

  it('opens an existing quest for editing and saves changes', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'quest-1', title: 'Old title', status: 'active' }),
    ])
    const wrapper = mount(App)

    await wrapper.get('[aria-label="Edit Old title"]').trigger('click')
    expect(wrapper.get('.quest-dialog h2').text()).toBe('Edit quest')
    expect((wrapper.get('#quest-title').element as HTMLInputElement).value).toBe('Old title')

    await wrapper.get('#quest-title').setValue('New title')
    await wrapper.get('.quest-form').trigger('submit')

    expect(wrapper.get('article h3').text()).toBe('New title')
    expect(
      JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0],
    ).toMatchObject({
      id: 'quest-1',
      title: 'New title',
      status: 'active',
    })

  })

  it('opens the new quest dialog from the section button and creates a quest', async () => {
    const wrapper = mount(App)

    await wrapper.get('.section-heading-actions button').trigger('click')
    expect(wrapper.get('.quest-dialog').attributes('open')).toBeDefined()
    expect(wrapper.get('.quest-dialog h2').text()).toBe('Create a quest')

    await wrapper.get('#quest-title').setValue('A fresh quest')
    await wrapper.get('.quest-form').trigger('submit')

    expect(wrapper.get('article h3').text()).toBe('A fresh quest')
    expect(wrapper.get('.quest-dialog').attributes('open')).toBeUndefined()
  })

  it('shows manual progress only while editing an eligible quest', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'quest-1', title: 'Quest', manualProgress: 25 }),
    ])
    const wrapper = mount(App)

    expect(wrapper.find('.manual-progress').exists()).toBe(false)
    expect(wrapper.find('#quest-manual-progress').exists()).toBe(false)

    await wrapper.get('[aria-label="Edit Quest"]').trigger('click')
    const progressInput = wrapper.get('#quest-manual-progress')
    expect((progressInput.element as HTMLInputElement).value).toBe('25')

    await progressInput.setValue('65')
    await wrapper.get('.quest-form').trigger('submit')

    const savedQuest = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0]
    expect(savedQuest.manualProgress).toBe(65)
    expect(wrapper.find('#quest-manual-progress').exists()).toBe(false)
  })

  it('places edit in the card heading and archive/delete in the right-side action group', () => {
    saveQuests(window.localStorage, [makeQuest({ id: 'quest-1', title: 'Quest' })])
    const wrapper = mount(App)
    const card = wrapper.get('article')

    expect(card.get('.quest-card-tools [aria-label="Edit Quest"]').attributes('aria-label')).toBe(
      'Edit Quest',
    )
    expect(card.get('.quest-management-actions').text()).toContain('Archive')
    expect(
      card
        .get('.quest-management-actions [aria-label="Permanently delete Quest"]')
        .attributes('aria-label'),
    ).toBe('Permanently delete Quest')
  })

  it('orders active quests above archived quests by default', () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'archived', title: 'Archived quest', status: 'archived' }),
      makeQuest({ id: 'active', title: 'Active quest', status: 'active' }),
    ])
    const wrapper = mount(App)

    expect(wrapper.findAll('article h3').map((heading) => heading.text())).toEqual([
      'Active quest',
      'Archived quest',
    ])
  })

  it('filters quests by status and sorts visible quests by title', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'active-z', title: 'Zulu', status: 'active' }),
      makeQuest({ id: 'active-a', title: 'Alpha', status: 'active' }),
      makeQuest({ id: 'planned', title: 'Bravo', status: 'planned' }),
    ])
    const wrapper = mount(App)

    await wrapper.get('#quest-status-filter').setValue('active')
    await wrapper.get('#quest-sort').setValue('title')

    expect(wrapper.findAll('article h3').map((heading) => heading.text())).toEqual([
      'Alpha',
      'Zulu',
    ])
  })

  it('asks whether to promote or remove subquests before deleting an active quest', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'parent', title: 'Parent', status: 'active' }),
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
    expect(
      savedQuests.find((quest: { id: string }) => quest.id === 'dependent')?.prerequisiteIds,
    ).toEqual([])
    wrapper.unmount()
  })

  it('can delete a planned quest and all its nested subquests from the dialog', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'parent', title: 'Parent', status: 'planned' }),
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
