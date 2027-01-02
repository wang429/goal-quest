import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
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

  it('previews quest descriptions on cards and edits notes in the quest dialog', async () => {
    saveQuests(window.localStorage, [
      makeQuest({
        id: 'quest-1',
        title: 'Quest',
        status: 'active',
        description: 'A little context for this quest',
        notes: 'An update kept off the card',
      }),
    ])
    const wrapper = mount(App)
    const card = wrapper.get('.quest-card')

    expect(card.get('.quest-description').text()).toBe('A little context for this quest')
    expect(card.text()).not.toContain('An update kept off the card')

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
    await wrapper.get('[aria-label="Edit Quest"]').trigger('click')
    expect((wrapper.get('#quest-description').element as HTMLTextAreaElement).value).toBe(
      'A little context for this quest',
    )
    expect((wrapper.get('#quest-notes').element as HTMLTextAreaElement).value).toBe(
      'An update kept off the card',
    )

    await wrapper.get('#quest-description').setValue('Updated context')
    await wrapper.get('#quest-notes').setValue('A newer update')
    await wrapper.get('.quest-form').trigger('submit')

    expect(card.get('.quest-description').text()).toBe('Updated context')
    expect(card.text()).not.toContain('A newer update')
    expect(
      JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0],
    ).toMatchObject({
      description: 'Updated context',
      notes: 'A newer update',
    })

    await wrapper.get('[aria-label="Edit Quest"]').trigger('click')
    await wrapper.get('#quest-description').setValue('')
    await wrapper.get('#quest-notes').setValue('')
    await wrapper.get('.quest-form').trigger('submit')

    expect(card.find('.quest-description').exists()).toBe(false)
    const savedQuest = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0]
    expect(savedQuest).not.toHaveProperty('description')
    expect(savedQuest).not.toHaveProperty('notes')
  })

  it('updates notes in a focused dialog without changing other quest details', async () => {
    saveQuests(window.localStorage, [
      makeQuest({
        id: 'quest-1',
        title: 'Quest',
        status: 'active',
        description: 'Quest context',
        notes: 'Previous note',
        dueDate: '2026-02-01',
      }),
    ])
    const wrapper = mount(App)

    await wrapper.get('[aria-label="Notes for Quest"]').trigger('click')
    const notesDialog = wrapper.get('.notes-dialog')
    expect(notesDialog.get('h2').text()).toBe('Notes for Quest')
    expect(notesDialog.find('#quest-title').exists()).toBe(false)
    expect((notesDialog.get('#quick-notes').element as HTMLTextAreaElement).value).toBe(
      'Previous note',
    )

    await notesDialog.get('#quick-notes').setValue('Updated note')
    await notesDialog.get('.quest-form').trigger('submit')

    expect(notesDialog.attributes('open')).toBeUndefined()
    expect(wrapper.get('[aria-label="Notes for Quest"]').text().trim()).toBe('Notes')
    expect(wrapper.get('[aria-label="Notes for Quest"] svg').attributes('aria-hidden')).toBe('true')
    const savedQuest = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0]
    expect(savedQuest).toMatchObject({
      title: 'Quest',
      status: 'active',
      description: 'Quest context',
      notes: 'Updated note',
      dueDate: '2026-02-01',
    })

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
    await wrapper.get('[aria-label="Edit Quest"]').trigger('click')
    expect((wrapper.get('#quest-notes').element as HTMLTextAreaElement).value).toBe('Updated note')
  })

  it('opens the new quest dialog from the section button and creates a quest', async () => {
    const wrapper = mount(App)

    const createButton = wrapper
      .findAll('.section-heading-actions button')
      .find((button) => button.text().includes('New quest'))
    if (!createButton) throw new Error('Expected the new quest button.')
    await createButton.trigger('click')
    expect(wrapper.get('.quest-dialog').attributes('open')).toBeDefined()
    expect(wrapper.get('.quest-dialog h2').text()).toBe('Create a quest')

    await wrapper.get('#quest-title').setValue('A fresh quest')
    await wrapper.get('.quest-form').trigger('submit')

    expect(wrapper.get('article h3').text()).toBe('A fresh quest')
    expect(wrapper.get('.quest-dialog').attributes('open')).toBeUndefined()
  })

  it('requires confirmation before replacing quests from a backup', async () => {
    const currentQuest = makeQuest({ id: 'current', title: 'Current quest' })
    const restoredQuest = makeQuest({ id: 'restored', title: 'Restored quest' })
    saveQuests(window.localStorage, [currentQuest])
    const wrapper = mount(App)
    const file = new File(
      [JSON.stringify({ version: 1, quests: [restoredQuest] })],
      'backup.json',
      { type: 'application/json' },
    )
    Object.defineProperty(file, 'text', {
      value: vi
        .fn<() => Promise<string>>()
        .mockResolvedValue(JSON.stringify({ version: 1, quests: [restoredQuest] })),
    })
    const fileInput = wrapper.get('input[type="file"]').element as HTMLInputElement
    Object.defineProperty(fileInput, 'files', { configurable: true, value: [file] })
    const importButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Import backup')
    if (!importButton) throw new Error('Expected the import backup button.')

    await importButton.trigger('click')
    await fileInput.dispatchEvent(new Event('change'))
    await vi.waitFor(() => expect(wrapper.get('.restore-dialog').attributes('open')).toBeDefined())

    expect(wrapper.get('.restore-dialog').text()).toContain('will replace all quests')
    expect(JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests).toEqual([
      currentQuest,
    ])
    await wrapper.get('.restore-dialog .dialog-actions .button-secondary').trigger('click')
    expect(JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests).toEqual([
      currentQuest,
    ])

    Object.defineProperty(fileInput, 'files', { configurable: true, value: [file] })
    await fileInput.dispatchEvent(new Event('change'))
    await vi.waitFor(() => expect(wrapper.get('.restore-dialog').attributes('open')).toBeDefined())
    await wrapper.get('.restore-dialog .button-danger').trigger('click')

    expect(wrapper.get('.restore-dialog').attributes('open')).toBeUndefined()
    expect(JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests).toEqual([
      restoredQuest,
    ])
    expect(wrapper.get('.toast').text()).toContain('Restored backup: backup.json')
  })

  it('updates eligible manual progress in view mode and retains the edit form control', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'quest-1', title: 'Quest', manualProgress: 25 }),
    ])
    const wrapper = mount(App)

    expect(wrapper.find('.manual-progress').exists()).toBe(false)
    expect(wrapper.find('#quest-manual-progress').exists()).toBe(false)

    await wrapper.get('#status-toggle-planned').trigger('click')
    const quickProgress = wrapper.get('#manual-progress-quest-1')
    expect((quickProgress.element as HTMLInputElement).value).toBe('25')
    const percentageInput = wrapper.get('#manual-progress-number-quest-1')
    expect((percentageInput.element as HTMLInputElement).value).toBe('25')
    expect(percentageInput.attributes('maxlength')).toBe('3')
    expect(percentageInput.attributes('inputmode')).toBe('numeric')
    await percentageInput.setValue('100')
    expect((quickProgress.element as HTMLInputElement).value).toBe('100')
    await percentageInput.setValue('42')
    expect((quickProgress.element as HTMLInputElement).value).toBe('42')
    await quickProgress.setValue('65')
    expect((percentageInput.element as HTMLInputElement).value).toBe('65')
    expect(
      JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0].manualProgress,
    ).toBe(65)

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
    expect(quickProgress.element.closest('[draggable="true"]')).toBeNull()
    await wrapper.get('[aria-label="Edit Quest"]').trigger('click')
    const progressInput = wrapper.get('#quest-manual-progress')
    expect((progressInput.element as HTMLInputElement).value).toBe('65')

    await progressInput.setValue('65')
    await wrapper.get('.quest-form').trigger('submit')

    const savedQuest = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0]
    expect(savedQuest.manualProgress).toBe(65)
    expect(wrapper.find('#quest-manual-progress').exists()).toBe(false)
  })

  it('locks progress and checklist controls on completed quests until reopened', async () => {
    saveQuests(window.localStorage, [
      makeQuest({
        id: 'completed-progress',
        title: 'Progress quest',
        status: 'completed',
        manualProgress: 35,
      }),
      makeQuest({
        id: 'completed-checklist',
        title: 'Checklist quest',
        status: 'completed',
        checklist: [{ id: 'item-1', title: 'First step', completed: false }],
      }),
    ])
    const wrapper = mount(App)
    await wrapper.get('#status-group-completed summary').trigger('click')

    const progressCard = wrapper
      .findAll('.quest-card')
      .find((card) => card.get('h3').text() === 'Progress quest')
    const checklistCard = wrapper
      .findAll('.quest-card')
      .find((card) => card.get('h3').text() === 'Checklist quest')
    if (!progressCard || !checklistCard) throw new Error('Expected both completed quests.')

    expect(progressCard.get('.quick-progress-slider').attributes('disabled')).toBeDefined()
    expect(progressCard.get('.quick-progress-number input').attributes('disabled')).toBeDefined()
    expect(checklistCard.get('input[type="checkbox"]').attributes('disabled')).toBeDefined()

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
    await progressCard.get('[aria-label="Edit Progress quest"]').trigger('click')
    expect(wrapper.get('#quest-manual-progress').attributes('disabled')).toBeDefined()
    await wrapper.get('[aria-label="Close quest dialog"]').trigger('click')

    await checklistCard.get('[aria-label="Edit Checklist quest"]').trigger('click')
    expect(wrapper.get('#quest-checklist').attributes('disabled')).toBeDefined()
  })

  it('places edit in the card heading and archive/delete in the right-side action group', async () => {
    saveQuests(window.localStorage, [makeQuest({ id: 'quest-1', title: 'Quest' })])
    const wrapper = mount(App)
    await wrapper.get('#status-toggle-planned').trigger('click')
    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
    const card = wrapper.get('article')

    expect(card.get('.quest-card-tools [aria-label="Edit Quest"]').attributes('aria-label')).toBe(
      'Edit Quest',
    )
    expect(card.get('.quest-management-actions').text()).toContain('Archive')
    expect(
      card
        .get('.quest-management-actions [aria-label="Delete Quest"]')
        .attributes('aria-label'),
    ).toBe('Delete Quest')
  })

  it('limits view mode to everyday actions while edit mode unlocks quest management', async () => {
    saveQuests(window.localStorage, [
      makeQuest({
        id: 'quest-1',
        title: 'Quest',
        status: 'planned',
        checklist: [{ id: 'item-1', title: 'First step', completed: false }],
      }),
    ])
    const wrapper = mount(App)
    await wrapper.get('#status-toggle-planned').trigger('click')
    const card = wrapper.get('.quest-card')

    expect(wrapper.get('[aria-label="Enter edit mode"]').attributes('aria-pressed')).toBe('false')
    expect(wrapper.get('.section-heading-actions .button-primary').text()).toBe('+ New quest')
    expect(card.find('[aria-label="Edit Quest"]').exists()).toBe(false)
    expect(card.find('[aria-label="Move Quest up"]').exists()).toBe(false)
    expect(card.find('[aria-label="Delete Quest"]').exists()).toBe(false)
    expect(card.attributes('draggable')).toBeUndefined()
    expect(card.get('.quest-card-title').attributes('draggable')).toBe('false')
    expect(card.text()).toContain('Activate')
    expect(card.text()).toContain('Mark complete')
    expect(card.get('.completion-button').text().trim()).toBe('Mark complete')
    expect(card.get('.completion-button svg').attributes('aria-hidden')).toBe('true')
    expect(card.text()).toContain('Archive')
    expect(card.text()).toContain('Notes')
    expect(card.find('.quick-progress').exists()).toBe(false)

    await card.get('input[type="checkbox"]').setValue(true)
    expect(card.get('.checklist label').classes()).toContain('is-completed')
    expect(
      JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0].checklist[0]
        .completed,
    ).toBe(true)

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')

    expect(wrapper.get('[aria-label="Exit edit mode"]').attributes('aria-pressed')).toBe('true')
    expect(card.find('[aria-label="Edit Quest"]').exists()).toBe(true)
    expect(card.get('.edit-quest-button').text().trim()).toBe('Edit')
    expect(card.find('[aria-label="Move Quest up"]').exists()).toBe(true)
    expect(card.find('[aria-label="Delete Quest"]').exists()).toBe(true)
    expect(card.get('.quest-card-title').attributes('draggable')).toBe('true')
  })

  it('shows active quests by default and groups the available statuses', () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'archived', title: 'Archived quest', status: 'archived' }),
      makeQuest({ id: 'active', title: 'Active quest', status: 'active' }),
      makeQuest({ id: 'completed', title: 'Completed quest', status: 'completed' }),
      makeQuest({ id: 'planned', title: 'Planned quest', status: 'planned' }),
    ])
    const wrapper = mount(App)

    expect(
      wrapper
        .get('#status-group-active')
        .findAll('article h3')
        .map((heading) => heading.text()),
    ).toEqual(['Active quest'])
    expect(wrapper.findAll('.quest-group-title').map((heading) => heading.text())).toEqual([
      'Active',
      'Planned',
      'Completed',
      'Archived',
    ])
    expect(wrapper.get('#status-group-active').element).toHaveProperty('open', true)
    expect(wrapper.get('#status-group-planned').element).toHaveProperty('open', false)
    expect(wrapper.get('.capacity-completed').attributes('aria-label')).toBe('Completed quests')
    expect(wrapper.get('.capacity-completed strong').text()).toBe('1')
    expect(wrapper.findAll('.quest-group-count').map((count) => count.text())).toEqual([
      '1',
      '1',
      '1',
      '1',
    ])
  })

  it('keeps status groups independently collapsible', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'active', status: 'active' }),
      makeQuest({ id: 'planned', status: 'planned' }),
    ])
    const wrapper = mount(App)
    const activeGroup = wrapper.get('#status-group-active')
    const plannedGroup = wrapper.get('#status-group-planned')

    expect(wrapper.find('#status-filter-options').exists()).toBe(false)
    expect(activeGroup.element).toHaveProperty('open', true)
    expect(plannedGroup.element).toHaveProperty('open', false)

    await plannedGroup.get('summary').trigger('click')
    expect(plannedGroup.element).toHaveProperty('open', true)
    expect(activeGroup.element).toHaveProperty('open', true)

    await activeGroup.get('summary').trigger('click')
    expect(activeGroup.element).toHaveProperty('open', false)
  })

  it('sorts quests independently within each status group', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'active-z', title: 'Zulu', status: 'active' }),
      makeQuest({ id: 'active-a', title: 'Alpha', status: 'active' }),
      makeQuest({ id: 'planned', title: 'Bravo', status: 'planned' }),
    ])
    const wrapper = mount(App)

    await wrapper.get('#quest-sort').setValue('title')

    const groups = wrapper.findAll('.quest-status-group')
    expect(groups[0]?.findAll('article h3').map((heading) => heading.text())).toEqual([
      'Alpha',
      'Zulu',
    ])
    expect(groups[1]?.findAll('article h3').map((heading) => heading.text())).toEqual(['Bravo'])
  })

  it('filters by multiple quest types with selected options highlighted', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'main', title: 'Main', type: 'main', status: 'active' }),
      makeQuest({ id: 'side', title: 'Side', type: 'side', status: 'active' }),
    ])
    const wrapper = mount(App)

    await wrapper.get('#type-filter-main').setValue(false)

    expect(wrapper.findAll('article h3').map((heading) => heading.text())).toEqual(['Side'])
    expect(
      wrapper.get('#type-filter-side').element.parentElement?.classList.contains('is-selected'),
    ).toBe(true)
  })

  it('moves a quest into a different status group by dropping it there', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'planned', title: 'Planned' }),
      makeQuest({ id: 'active', title: 'Active', status: 'active' }),
    ])
    const wrapper = mount(App)
    await wrapper.get('#status-toggle-planned').trigger('click')
    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')

    const plannedCard = wrapper
      .findAll('article')
      .find((card) => card.get('h3').text() === 'Planned')
    const activeCard = wrapper.findAll('article').find((card) => card.get('h3').text() === 'Active')
    if (!plannedCard || !activeCard) throw new Error('Expected both status groups to be visible.')

    const dataTransfer = {
      effectAllowed: '',
      setData() {},
      getData() {
        return 'planned'
      },
    }
    const dragStart = new Event('dragstart', { bubbles: true, cancelable: true })
    Object.defineProperty(dragStart, 'dataTransfer', { value: dataTransfer })
    plannedCard.get('.quest-card-title').element.dispatchEvent(dragStart)

    const dragOverCard = new Event('dragover', { bubbles: true, cancelable: true })
    Object.defineProperty(dragOverCard, 'clientY', { value: 0 })
    activeCard.element.dispatchEvent(dragOverCard)
    await nextTick()
    expect(activeCard.classes()).toContain('is-drop-before')

    const completedGroup = wrapper.get('#status-group-completed')
    const dragOverGroup = new Event('dragover', { bubbles: true, cancelable: true })
    completedGroup.element.dispatchEvent(dragOverGroup)
    await nextTick()
    expect(completedGroup.classes()).toContain('is-drop-target')
    expect(activeCard.classes()).not.toContain('is-drop-before')

    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperties(drop, {
      dataTransfer: { value: dataTransfer },
      clientY: { value: 0 },
    })
    activeCard.element.dispatchEvent(drop)
    await nextTick()
    expect(activeCard.classes()).not.toContain('is-drop-before')

    const savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'planned')?.status).toBe(
      'active',
    )
    const activeGroupHeadings = wrapper
      .findAll('.quest-status-group')[0]
      ?.findAll('article h3')
      .map((heading) => heading.text())
    expect(activeGroupHeadings).toEqual(['Planned', 'Active'])
  })

  it('uses distinct completion animations for the button and a completed-group drop', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'button-quest', title: 'Button quest' }),
      makeQuest({ id: 'drag-quest', title: 'Drag quest' }),
    ])
    const wrapper = mount(App)
    await wrapper.get('#status-toggle-planned').trigger('click')
    await wrapper.get('#status-toggle-completed').trigger('click')

    const plannedButtonCard = wrapper
      .findAll('.quest-card')
      .find((card) => card.get('h3').text() === 'Button quest')
    if (!plannedButtonCard) throw new Error('Expected the quest with the completion button.')
    await plannedButtonCard.get('.completion-button').trigger('click')
    await nextTick()
    const pendingButtonCard = wrapper
      .findAll('.quest-card')
      .find((card) => card.get('h3').text() === 'Button quest')
    if (!pendingButtonCard)
      throw new Error('Expected the quest to remain visible before completion.')
    expect(pendingButtonCard.classes()).toContain('is-completion-pending')
    expect(pendingButtonCard.get('.completion-button').attributes('disabled')).toBeDefined()
    expect(pendingButtonCard.get('.completion-button').text()).toContain('Completing')
    expect(
      JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests.find(
        (quest: { id: string }) => quest.id === 'button-quest',
      ).status,
    ).toBe('planned')

    await new Promise((resolve) => window.setTimeout(resolve, 380))
    await nextTick()

    const buttonCompletedCard = wrapper
      .findAll('.quest-card')
      .find((card) => card.get('h3').text() === 'Button quest')
    if (!buttonCompletedCard) throw new Error('Expected the button-completed quest.')
    expect(wrapper.get('.completed-star').classes()).toContain('is-flashing')

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
    const dragCard = wrapper
      .findAll('.quest-card')
      .find((card) => card.get('h3').text() === 'Drag quest')
    if (!dragCard) throw new Error('Expected the draggable quest.')
    const dataTransfer = {
      effectAllowed: '',
      setData() {},
      getData() {
        return 'drag-quest'
      },
    }
    const dragStart = new Event('dragstart', { bubbles: true, cancelable: true })
    Object.defineProperty(dragStart, 'dataTransfer', { value: dataTransfer })
    dragCard.get('.quest-card-title').element.dispatchEvent(dragStart)

    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(drop, 'dataTransfer', { value: dataTransfer })
    wrapper.get('#status-group-completed').element.dispatchEvent(drop)
    await nextTick()

    const dragCompletedCard = wrapper
      .findAll('.quest-card')
      .find((card) => card.get('h3').text() === 'Drag quest')
    if (!dragCompletedCard) throw new Error('Expected the dragged quest in Completed.')
    expect(dragCompletedCard.classes()).toContain('is-completion-drag')
    expect(dragCompletedCard.classes()).not.toContain('is-completion-button')
    expect(dragCompletedCard.find('.completion-flash-star').exists()).toBe(true)
  })

  it('asks whether to promote or remove subquests before deleting an active quest', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'parent', title: 'Parent', status: 'active' }),
      makeQuest({ id: 'child', title: 'Child', parentId: 'parent' }),
      makeQuest({ id: 'dependent', prerequisiteIds: ['parent'] }),
    ])
    const wrapper = mount(App, { attachTo: document.body })

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
    await wrapper.get('[aria-label="Delete Parent"]').trigger('click')
    await nextTick()
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.element.contains(document.activeElement)).toBe(true)
    expect(dialog.text()).toContain('Promote subquests')
    expect(dialog.text()).toContain('Delete subquests too')
    expect(dialog.text()).toContain('Delete 1 subquest.')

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
    await wrapper.get('#status-toggle-planned').trigger('click')

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
    await wrapper.get('[aria-label="Delete Parent"]').trigger('click')
    const dialog = wrapper.get('[role="dialog"]')
    await dialog.get('input[value="cascade"]').setValue()
    await dialog.get('form').trigger('submit')

    const savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.map((quest: { id: string }) => quest.id)).toEqual(['dependent'])
    expect(savedQuests[0]?.prerequisiteIds).toEqual([])
  })

  it('undoes a delete and restores promoted subquests and prerequisite links', async () => {
    const initialQuests = [
      makeQuest({ id: 'parent', title: 'Parent', status: 'active' }),
      makeQuest({ id: 'child', title: 'Child', parentId: 'parent' }),
      makeQuest({ id: 'dependent', prerequisiteIds: ['parent'] }),
    ]
    saveQuests(window.localStorage, initialQuests)
    const wrapper = mount(App, { attachTo: document.body })

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
    await wrapper.get('[aria-label="Delete Parent"]').trigger('click')
    const dialog = wrapper.get('.delete-dialog')
    expect(dialog.text()).toContain('You can undo this from the notification.')
    await dialog.get('input[value="promote"]').setValue()
    await dialog.get('form').trigger('submit')
    await nextTick()

    let savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.map((quest: { id: string }) => quest.id)).toEqual(['child', 'dependent'])
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'child')?.parentId).toBeNull()
    expect(
      savedQuests.find((quest: { id: string }) => quest.id === 'dependent')?.prerequisiteIds,
    ).toEqual([])

    const toast = wrapper.get('.toast')
    expect(toast.text()).toContain('Deleted “Parent”')
    expect(toast.get('.toast-action').text()).toBe('Undo')
    await toast.get('.toast-action').trigger('click')
    await nextTick()

    savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests).toEqual(initialQuests)
    expect(wrapper.find('.toast').exists()).toBe(false)
    wrapper.unmount()
  })

  it('undoes a cascaded delete from the notification tray', async () => {
    const initialQuests = [
      makeQuest({ id: 'parent', title: 'Parent', status: 'active' }),
      makeQuest({ id: 'child', title: 'Child', parentId: 'parent' }),
      makeQuest({ id: 'grandchild', title: 'Grandchild', parentId: 'child' }),
      makeQuest({ id: 'dependent', prerequisiteIds: ['parent', 'child'] }),
    ]
    saveQuests(window.localStorage, initialQuests)
    const wrapper = mount(App)

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
    await wrapper.get('[aria-label="Delete Parent"]').trigger('click')
    const dialog = wrapper.get('.delete-dialog')
    await dialog.get('input[value="cascade"]').setValue()
    await dialog.get('form').trigger('submit')
    await nextTick()

    expect(wrapper.get('.toast').text()).toContain('Deleted “Parent” and 2 subquests')
    await wrapper.get('.notification-tray-toggle').trigger('click')
    const trayItem = wrapper.get('.notification-tray-item')
    expect(trayItem.text()).toContain('Deleted “Parent” and 2 subquests')
    await trayItem.get('.notification-tray-action').trigger('click')
    await nextTick()

    expect(JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests).toEqual(
      initialQuests,
    )
    expect(wrapper.find('.toast').exists()).toBe(false)
    expect(wrapper.find('.notification-tray-item').exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not undo a deletion after the quest list has changed', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'deleted', title: 'Delete Me', status: 'active' }),
      makeQuest({ id: 'other', title: 'Other', status: 'active' }),
    ])
    const wrapper = mount(App)

    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')
    await wrapper.get('[aria-label="Delete Delete Me"]').trigger('click')
    await wrapper.get('.delete-dialog form').trigger('submit')
    await nextTick()

    const pauseButton = wrapper
      .get('#quest-card-other')
      .findAll('button')
      .find((button) => button.text().trim() === 'Pause')
    if (!pauseButton) throw new Error('Expected the Pause button.')
    await pauseButton.trigger('click')
    await nextTick()

    const deletionToast = wrapper
      .findAll('.toast')
      .find((toast) => toast.text().includes('Deleted “Delete Me”'))
    if (!deletionToast) throw new Error('Expected the deletion toast.')
    await deletionToast.get('.toast-action').trigger('click')
    await nextTick()

    const savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.map((quest: { id: string }) => quest.id)).toEqual(['other'])
    expect(savedQuests[0]?.status).toBe('planned')
    wrapper.unmount()
  })

  it('nests multi-level active subquests inside their parent in the quest summary', () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'main', title: 'Main Quest', type: 'main', status: 'active' }),
      makeQuest({
        id: 'child',
        title: 'Child Quest',
        type: 'side',
        parentId: 'main',
        status: 'active',
      }),
      makeQuest({
        id: 'grandchild',
        title: 'Grandchild Quest',
        type: 'side',
        parentId: 'child',
        status: 'active',
      }),
      makeQuest({ id: 'other', title: 'Other Side Quest', type: 'side', status: 'active' }),
      makeQuest({ id: 'planned', title: 'Planned Quest', type: 'side', status: 'planned' }),
    ])
    const wrapper = mount(App)

    const mainCard = wrapper.get('.summary-column-main .summary-card')
    expect(mainCard.get('.summary-card-title').text()).toBe('Main Quest')

    const child = mainCard.get('.summary-child')
    expect(child.get('.summary-child-title').text()).toBe('Child Quest')
    expect(child.get('.summary-children-nested .summary-child .summary-child-title').text()).toBe(
      'Grandchild Quest',
    )

    const sideColumnTitles = wrapper
      .get('.summary-column-side')
      .findAll('.summary-card-title')
      .map((title) => title.text())
    expect(sideColumnTitles).toEqual(['Other Side Quest'])
    expect(wrapper.findAll('.summary-card-title').map((title) => title.text())).not.toContain(
      'Planned Quest',
    )
  })

  it('scrolls to and highlights the quest description when a summary card is clicked', async () => {
    saveQuests(window.localStorage, [
      makeQuest({
        id: 'main',
        title: 'Main Quest',
        type: 'main',
        status: 'active',
        description: 'Main description',
      }),
      makeQuest({
        id: 'child',
        title: 'Child Quest',
        type: 'side',
        status: 'active',
        parentId: 'main',
        description: 'Child description',
      }),
    ])
    const scrollIntoView = vi.fn<() => void>()
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    })
    const wrapper = mount(App, { attachTo: document.body })

    await wrapper.get('.summary-card').trigger('click')
    await nextTick()

    const mainCard = wrapper.get('#quest-card-main')
    const mainDescription = mainCard.get('.quest-description').element
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView.mock.instances[0]).toBe(mainDescription)
    expect(mainCard.classes()).not.toContain('is-highlighted')
    expect(document.activeElement).toBe(mainCard.element)

    window.dispatchEvent(new Event('scrollend'))
    await nextTick()
    expect(mainCard.classes()).toContain('is-highlighted')

    scrollIntoView.mockClear()
    await wrapper.get('.summary-child').trigger('click')
    await nextTick()
    window.dispatchEvent(new Event('scrollend'))
    await nextTick()

    const childDescription = wrapper.get('#quest-card-child .quest-description').element
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView.mock.instances[0]).toBe(childDescription)
    expect(wrapper.get('#quest-card-child').classes()).toContain('is-highlighted')
    expect(mainCard.classes()).not.toContain('is-highlighted')
    wrapper.unmount()
  })
  it('creates and displays a quest with medium size', async () => {
    const wrapper = mount(App)
    await wrapper.get('.section-heading-actions .button-primary').trigger('click')
    await wrapper.get('#quest-title').setValue('Medium quest')
    await wrapper.get('#quest-size').setValue('medium')
    await wrapper.get('.quest-form').trigger('submit')

    expect(wrapper.get('.quest-card .size-label').text()).toBe('Medium')
    expect(JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0].size).toBe(
      'medium',
    )
  })

  it('shows only active quests in the summary without status labels', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'main', title: 'Main Quest', type: 'main', status: 'active' }),
      makeQuest({
        id: 'active-child',
        title: 'Active Child',
        status: 'active',
        parentId: 'main',
      }),
      makeQuest({
        id: 'planned-child',
        title: 'Planned Child',
        status: 'planned',
        parentId: 'main',
      }),
      makeQuest({
        id: 'completed-child',
        title: 'Completed Child',
        status: 'completed',
        parentId: 'main',
      }),
    ])
    const wrapper = mount(App)

    const mainCard = wrapper.get('.summary-column-main .summary-card')
    expect(mainCard.text()).toContain('Active Child')
    expect(mainCard.text()).not.toContain('Planned Child')
    expect(mainCard.text()).not.toContain('Completed Child')
    expect(mainCard.findAll('.summary-status-badge')).toHaveLength(0)
    expect(wrapper.findAll('.summary-card-title').map((title) => title.text())).toEqual([
      'Main Quest',
    ])
    expect(mainCard.get('.summary-child-title').text()).toBe('Active Child')
  })

  it('expands clickable subquests from a quest card chip', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'parent', title: 'Parent Quest' }),
      makeQuest({ id: 'child', title: 'Child Quest', parentId: 'parent' }),
      makeQuest({
        id: 'grandchild',
        title: 'Grandchild Quest',
        status: 'completed',
        parentId: 'child',
      }),
    ])
    const scrollIntoView = vi.fn<() => void>()
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    })
    const wrapper = mount(App, { attachTo: document.body })
    await wrapper.get('#status-toggle-planned').trigger('click')

    const parentCard = wrapper.get('#quest-card-parent')
    const toggle = parentCard.get('.subquest-toggle')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(toggle.text()).toContain('Subquests: 0/1')

    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(parentCard.text()).toContain('Child Quest')
    expect(parentCard.text()).toContain('Grandchild Quest')

    const childLink = parentCard
      .findAll('.subquest-link')
      .find((link) => link.text().includes('Child Quest'))
    if (!childLink) throw new Error('Expected a clickable child quest link.')
    await childLink.trigger('click')
    await nextTick()
    await nextTick()

    const childCard = wrapper.get('#quest-card-child')
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(childCard.element)
    window.dispatchEvent(new Event('scrollend'))
    await nextTick()
    expect(childCard.classes()).toContain('is-highlighted')
    wrapper.unmount()
  })

  it('completes an active quest from the summary star and offers undo in a toast', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'active', title: 'Active Quest', status: 'active' }),
    ])
    const scrollIntoView = vi.fn<() => void>()
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    })
    const wrapper = mount(App, { attachTo: document.body })

    await wrapper.get('.summary-complete-button').trigger('click')
    await nextTick()

    const pendingStar = wrapper.get('.summary-complete-button')
    expect(pendingStar.classes()).toContain('is-pending')
    expect(pendingStar.attributes('disabled')).toBeDefined()
    expect(
      JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0].status,
    ).toBe('active')
    expect(wrapper.find('.completion-toast').exists()).toBe(false)
    expect(scrollIntoView).not.toHaveBeenCalled()

    await new Promise((resolve) => window.setTimeout(resolve, 380))
    await nextTick()

    expect(
      JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0].status,
    ).toBe('completed')
    expect(wrapper.find('.summary-complete-button').exists()).toBe(false)
    const toast = wrapper.get('.toast')
    expect(toast.attributes('role')).toBe('status')
    expect(toast.find('.toast-timer').exists()).toBe(true)
    expect(toast.text()).toContain('Quest completed')
    expect(toast.text()).toContain('Active Quest')

    await toast.get('.toast-action').trigger('click')
    await nextTick()

    expect(
      JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0].status,
    ).toBe('active')
    expect(wrapper.find('.toast').exists()).toBe(false)
    expect(wrapper.find('.summary-complete-button').exists()).toBe(true)
    expect(scrollIntoView).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('undoes a summary completion and its auto-activated follow-up', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'first', title: 'First Quest', status: 'active' }),
      makeQuest({
        id: 'follow',
        title: 'Follow Up',
        status: 'planned',
        prerequisiteIds: ['first'],
      }),
    ])
    const wrapper = mount(App)

    await wrapper.get('.summary-complete-button').trigger('click')
    await new Promise((resolve) => window.setTimeout(resolve, 380))
    await nextTick()

    let savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'first')?.status).toBe(
      'completed',
    )
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'follow')?.status).toBe(
      'active',
    )
    expect(
      wrapper.findAll('.toast').some((toast) => toast.text().includes('Follow Up')),
    ).toBe(true)
    const completionToast = wrapper
      .findAll('.toast')
      .find((toast) => toast.text().includes('First Quest'))
    if (!completionToast) throw new Error('Expected a completion toast.')

    await completionToast.get('.toast-action').trigger('click')
    await nextTick()

    savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'first')?.status).toBe('active')
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'follow')?.status).toBe(
      'planned',
    )
    expect(wrapper.find('.toast').exists()).toBe(false)
    expect(wrapper.find('.notification-tray-count').exists()).toBe(false)
    wrapper.unmount()
  })

  it('dismisses toasts after 10 seconds and keeps them in the notification tray', async () => {
    vi.useFakeTimers()
    try {
      saveQuests(window.localStorage, [
        makeQuest({ id: 'active', title: 'Active Quest', status: 'active' }),
      ])
      const wrapper = mount(App)

      await wrapper.get('.summary-complete-button').trigger('click')
      await vi.advanceTimersByTimeAsync(360)
      await nextTick()
      expect(wrapper.find('.toast').exists()).toBe(true)
      expect(wrapper.find('.toast .toast-timer').exists()).toBe(true)

      await vi.advanceTimersByTimeAsync(9999)
      await nextTick()
      expect(wrapper.find('.toast').exists()).toBe(true)

      await vi.advanceTimersByTimeAsync(1)
      await nextTick()
      expect(wrapper.find('.toast').exists()).toBe(false)
      expect(wrapper.get('.notification-tray-count').text()).toBe('1')

      await wrapper.get('.notification-tray-toggle').trigger('click')
      expect(wrapper.get('.notification-tray-panel').text()).toContain(
        'Quest completed: Active Quest',
      )
      await wrapper.get('.notification-tray-clear').trigger('click')
      expect(wrapper.get('.notification-tray-panel').text()).toContain(
        'No recent notifications.',
      )
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows a toast for each quest status action', async () => {
    vi.useFakeTimers()
    try {
      saveQuests(window.localStorage, [
        makeQuest({ id: 'status', title: 'Status Quest', status: 'planned' }),
      ])
      const wrapper = mount(App)
      const card = () => wrapper.get('#quest-card-status')
      const clickAction = async (label: string): Promise<void> => {
        const button = card()
          .findAll('button')
          .find((candidate) => candidate.text().trim() === label)
        if (!button) throw new Error(`Expected the ${label} button.`)
        await button.trigger('click')
        await nextTick()
      }
      const newestToastText = (): string => wrapper.get('.toast').text()

      await clickAction('Activate')
      expect(newestToastText()).toContain('Activated “Status Quest”')

      await clickAction('Pause')
      expect(newestToastText()).toContain('Paused “Status Quest”')

      await clickAction('Mark complete')
      await vi.advanceTimersByTimeAsync(380)
      await nextTick()
      expect(newestToastText()).toContain('Quest completed: Status Quest')
      expect(wrapper.get('.toast .toast-action').text()).toBe('Undo')

      await clickAction('Reopen')
      expect(newestToastText()).toContain('Reopened “Status Quest”')

      await clickAction('Archive')
      expect(newestToastText()).toContain('Archived “Status Quest”')

      await clickAction('Restore')
      expect(newestToastText()).toContain('Restored “Status Quest”')
      expect(wrapper.get('.toast-action').text()).toBe('Undo')
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('offers undo on status notifications in the notification tray', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'tray-undo', title: 'Tray Undo', status: 'planned' }),
    ])
    const wrapper = mount(App)

    const activateButton = wrapper
      .get('#quest-card-tray-undo')
      .findAll('button')
      .find((button) => button.text().trim() === 'Activate')
    if (!activateButton) throw new Error('Expected the Activate button.')
    await activateButton.trigger('click')
    await nextTick()

    expect(wrapper.get('.toast .toast-action').text()).toBe('Undo')
    await wrapper.get('.notification-tray-toggle').trigger('click')
    const trayItem = wrapper.get('.notification-tray-item')
    expect(trayItem.text()).toContain('Activated “Tray Undo”')
    expect(trayItem.get('.notification-tray-action').text()).toBe('Undo')

    await trayItem.get('.notification-tray-action').trigger('click')
    await nextTick()

    expect(
      JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests[0].status,
    ).toBe('planned')
    expect(wrapper.find('.toast').exists()).toBe(false)
    expect(wrapper.find('.notification-tray-item').exists()).toBe(false)
    wrapper.unmount()
  })

  it('clears individual notifications without clearing the others', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'clear-one', title: 'Clear Individual', status: 'planned' }),
    ])
    const wrapper = mount(App)
    const clickAction = async (label: string): Promise<void> => {
      const button = wrapper
        .get('#quest-card-clear-one')
        .findAll('button')
        .find((candidate) => candidate.text().trim() === label)
      if (!button) throw new Error(`Expected the ${label} button.`)
      await button.trigger('click')
      await nextTick()
    }

    await clickAction('Activate')
    await clickAction('Pause')
    expect(wrapper.findAll('.toast')).toHaveLength(2)
    expect(wrapper.get('.notification-tray-count').text()).toBe('2')

    const pausedToast = wrapper
      .findAll('.toast')
      .find((toast) => toast.text().includes('Paused “Clear Individual”'))
    if (!pausedToast) throw new Error('Expected the paused toast.')
    await pausedToast.get('.toast-dismiss').trigger('click')
    await nextTick()

    expect(wrapper.findAll('.toast')).toHaveLength(1)
    expect(wrapper.get('.toast').text()).toContain('Activated “Clear Individual”')
    expect(wrapper.get('.notification-tray-count').text()).toBe('1')

    await wrapper.get('.notification-tray-toggle').trigger('click')
    expect(wrapper.findAll('.notification-tray-item')).toHaveLength(1)
    await wrapper.get('.notification-tray-item-clear').trigger('click')
    await nextTick()

    expect(wrapper.find('.notification-tray-item').exists()).toBe(false)
    expect(wrapper.find('.toast').exists()).toBe(false)
    expect(wrapper.find('.notification-tray-count').exists()).toBe(false)
    wrapper.unmount()
  })

  it('auto-activates a single unlocked follow-up when a quest completes', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'first', title: 'First Quest', status: 'active' }),
      makeQuest({
        id: 'follow',
        title: 'Follow Up',
        status: 'planned',
        prerequisiteIds: ['first'],
      }),
    ])
    const wrapper = mount(App)

    await wrapper.get('#quest-card-first .completion-button').trigger('click')
    await new Promise((resolve) => window.setTimeout(resolve, 380))
    await nextTick()

    const savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'first')?.status).toBe(
      'completed',
    )
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'follow')?.status).toBe(
      'active',
    )
    expect(
      wrapper.findAll('.toast').some((toast) => toast.text().includes('Follow Up')),
    ).toBe(true)
    expect(wrapper.find('.follow-up-dialog[open]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('prompts when multiple follow-ups unlock and activates the chosen ones', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'done', title: 'Done', status: 'active' }),
      makeQuest({
        id: 'one',
        title: 'One',
        status: 'planned',
        prerequisiteIds: ['done'],
      }),
      makeQuest({
        id: 'two',
        title: 'Two',
        status: 'planned',
        prerequisiteIds: ['done'],
      }),
    ])
    const wrapper = mount(App, { attachTo: document.body })

    await wrapper.get('#quest-card-done .completion-button').trigger('click')
    await new Promise((resolve) => window.setTimeout(resolve, 380))
    await nextTick()
    await nextTick()

    const dialog = wrapper.get('.follow-up-dialog')
    expect(dialog.attributes('open')).toBeDefined()
    expect(dialog.findAll('.follow-up-item strong').map((item) => item.text())).toEqual([
      'One',
      'Two',
    ])
    const doneButton = dialog.findAll('button').find((button) => button.text() === 'Done')
    if (!doneButton) throw new Error('Expected a done button in the follow-up dialog.')
    expect(document.activeElement).toBe(doneButton.element)

    const oneItem = dialog
      .findAll('.follow-up-item')
      .find((item) => item.get('strong').text() === 'One')
    if (!oneItem) throw new Error('Expected the first follow-up item.')
    await oneItem.get('.button-primary').trigger('click')
    await nextTick()

    let savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'one')?.status).toBe('active')
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'two')?.status).toBe('planned')
    expect(wrapper.get('.toast').text()).toContain('Activated follow-up quest: One')

    const updatedOneItem = dialog
      .findAll('.follow-up-item')
      .find((item) => item.get('strong').text() === 'One')
    expect(updatedOneItem?.text()).toContain('Activated')
    await doneButton.trigger('click')
    await nextTick()
    expect(dialog.attributes('open')).toBeUndefined()

    savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'two')?.status).toBe('planned')
    wrapper.unmount()
  })

  it('explains when a newly unlocked follow-up is blocked by active limits', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'active-main', title: 'Active Main', type: 'main', status: 'active' }),
      makeQuest({ id: 'done', title: 'Done', status: 'active' }),
      makeQuest({
        id: 'next-main',
        title: 'Next Main',
        type: 'main',
        status: 'planned',
        prerequisiteIds: ['done'],
      }),
    ])
    const wrapper = mount(App)

    await wrapper.get('#quest-card-done .completion-button').trigger('click')
    await new Promise((resolve) => window.setTimeout(resolve, 380))
    await nextTick()
    await nextTick()

    const dialog = wrapper.get('.follow-up-dialog')
    expect(dialog.attributes('open')).toBeDefined()
    expect(dialog.text()).toContain('Next Main')
    expect(dialog.text()).toContain('Another Main Quest is already active.')
    expect(dialog.find('.follow-up-item .button-primary').exists()).toBe(false)
    expect(
      JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests.find(
        (quest: { id: string }) => quest.id === 'next-main',
      )?.status,
    ).toBe('planned')
    wrapper.unmount()
  })

  it('activates a follow-up when a quest is dropped into Completed', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'first', title: 'First Quest' }),
      makeQuest({
        id: 'follow',
        title: 'Follow Up',
        status: 'planned',
        prerequisiteIds: ['first'],
      }),
    ])
    const wrapper = mount(App)
    await wrapper.get('#status-toggle-planned').trigger('click')
    await wrapper.get('[aria-label="Enter edit mode"]').trigger('click')

    const dataTransfer = {
      effectAllowed: '',
      setData() {},
      getData() {
        return 'first'
      },
    }
    const dragStart = new Event('dragstart', { bubbles: true, cancelable: true })
    Object.defineProperty(dragStart, 'dataTransfer', { value: dataTransfer })
    wrapper.get('#quest-card-first .quest-card-title').element.dispatchEvent(dragStart)

    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(drop, 'dataTransfer', { value: dataTransfer })
    wrapper.get('#status-group-completed').element.dispatchEvent(drop)
    await nextTick()
    await nextTick()

    const savedQuests = JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'first')?.status).toBe(
      'completed',
    )
    expect(savedQuests.find((quest: { id: string }) => quest.id === 'follow')?.status).toBe(
      'active',
    )
    wrapper.unmount()
  })
  it('activates a Main Quest subquest under the active Main Quest without using the Main slot', async () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'main', title: 'Main Quest', type: 'main', status: 'active' }),
      makeQuest({
        id: 'sub-main',
        title: 'Sub Main',
        type: 'main',
        parentId: 'main',
      }),
    ])
    const wrapper = mount(App)
    await wrapper.get('#status-toggle-planned').trigger('click')

    const card = wrapper.get('#quest-card-sub-main')
    const activateButton = card.get('.quest-state-actions .button-primary')
    expect(activateButton.attributes('disabled')).toBeUndefined()
    await activateButton.trigger('click')
    await nextTick()

    expect(
      JSON.parse(window.localStorage.getItem('goal-quest:data') ?? '{}').quests.find(
        (quest: { id: string }) => quest.id === 'sub-main',
      )?.status,
    ).toBe('active')
    expect(wrapper.find('.capacity-details').exists()).toBe(false)
    expect(wrapper.get('.summary-column-main .summary-column-count').text()).toBe('1/1')
    expect(wrapper.get('.summary-column-major .summary-column-count').text()).toBe('0/3')
    expect(wrapper.get('.summary-column-side .summary-column-count').text()).toBe('0')
    expect(wrapper.get('.capacity-active-count').text()).toContain('2')
  })

  it('shows active counters next to each quest summary section', () => {
    saveQuests(window.localStorage, [
      makeQuest({ id: 'main', title: 'Main', type: 'main', status: 'active' }),
      makeQuest({ id: 'major-1', title: 'Major One', type: 'major', status: 'active' }),
      makeQuest({ id: 'major-2', title: 'Major Two', type: 'major', status: 'active' }),
      makeQuest({ id: 'major-planned', title: 'Planned Major', type: 'major' }),
      makeQuest({ id: 'side', title: 'Side', type: 'side', status: 'active' }),
    ])
    const wrapper = mount(App)

    expect(wrapper.find('.capacity-details').exists()).toBe(false)
    expect(wrapper.get('.summary-column-main .summary-column-heading').text()).toBe('Main Quests1/1')
    expect(wrapper.get('.summary-column-major .summary-column-heading').text()).toBe(
      'Major Quests2/3',
    )
    expect(wrapper.get('.summary-column-side .summary-column-heading').text()).toBe('Side Quests1')
  })
})
