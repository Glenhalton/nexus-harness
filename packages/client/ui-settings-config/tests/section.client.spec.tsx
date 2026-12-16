// @vitest-environment jsdom
/** The Config section: its heading, its collapsible tab headers, and which tab pages are mounted. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ConfigSettingsSection } from '../src/client/ConfigSettingsSection.tsx'
import type { ConfigSettingsSectionProps, ConfigSettingsTabEntry } from '../src/client/ConfigSettingsSection.tsx'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en) => en[key]

function renderSection(rows: readonly ConfigSettingsTabEntry[]) {
  const props = {
    t,
    useConfigTabs: (selector: (value: readonly ConfigSettingsTabEntry[]) => unknown) => selector(rows),
    renderSlot: (_name: string, owner: { view: string }, options: { only?: string }) => (
      <span>{`${options.only}:${owner.view}`}</span>
    ),
  } as Partial<ConfigSettingsSectionProps> as ConfigSettingsSectionProps
  render(<ConfigSettingsSection {...props} />)
}

const ROWS: ConfigSettingsTabEntry[] = [
  { id: 'models', order: 10, label: 'Model Preferences' },
  { id: 'other', order: 20, label: 'Other' },
]

describe('ConfigSettingsSection', () => {
  it('leads with its heading and says so when no tab is contributed', () => {
    renderSection([])

    expect(screen.getByRole('heading', { name: en.title })).toBeTruthy()
    expect(screen.getByText(en.intro)).toBeTruthy()
    expect(screen.getByText(en.empty)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('opens the first tab by default and gives each header its description', () => {
    renderSection(ROWS)

    const first = screen.getByRole('button', { name: /Model Preferences/ })
    const second = screen.getByRole('button', { name: /Other/ })
    expect(first.getAttribute('aria-expanded')).toBe('true')
    expect(second.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('models:summary')).toBeTruthy()
    expect(screen.getByText('other:summary')).toBeTruthy()

    const region = screen.getByRole('region', { name: /Model Preferences/ })
    expect(region.id).toBe(first.getAttribute('aria-controls'))
    expect(region.textContent).toBe('models:page')
    // A tab never opened has no page mounted.
    expect(screen.queryByText('other:page')).toBeNull()
  })

  it('toggles tabs independently and keeps a collapsed page mounted', () => {
    renderSection(ROWS)
    const first = screen.getByRole('button', { name: /Model Preferences/ })
    const second = screen.getByRole('button', { name: /Other/ })

    fireEvent.click(second)
    expect(second.getAttribute('aria-expanded')).toBe('true')
    expect(first.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('other:page')).toBeTruthy()

    fireEvent.click(first)
    expect(first.getAttribute('aria-expanded')).toBe('false')
    const collapsed = screen.getByText('models:page').closest('[role="region"]')
    expect(collapsed).toHaveProperty('hidden', true)

    fireEvent.click(first)
    expect(first.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('models:page').closest('[role="region"]')).toHaveProperty('hidden', false)
  })
})
