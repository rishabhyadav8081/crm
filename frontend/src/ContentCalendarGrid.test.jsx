import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { calendarWeeks, ContentCalendarGrid } from './ContentCalendarGrid.jsx'

test('builds complete UTC weeks, including leap day', () => {
    const weeks = calendarWeeks('2024-02')
    assert.equal(weeks.length, 5)
    assert.deepEqual(weeks[0], [null, null, null, null, '2024-02-01', '2024-02-02', '2024-02-03'])
    assert.equal(weeks.flat().filter(Boolean).length, 29)
    assert.ok(weeks.flat().includes('2024-02-29'))
})

test('rejects invalid month values', () => {
    for (const month of ['2024-00', '2024-13', '2024-2', '', null]) {
        assert.deepEqual(calendarWeeks(month), [])
    }
})

test('shows each destination and its posting state', () => {
    const item = { id: 'i1', date: '2026-12-03', title: 'Holiday post', kind: 'graphic', ready: true, destinations: [{ clientId: 'c1', platform: 'Instagram', status: 'posted' }, { clientId: 'c2', platform: 'Facebook', status: 'pending' }] }
    const html = renderToStaticMarkup(React.createElement(ContentCalendarGrid, { month: '2026-12', items: [item], clientNames: { c1: 'Alpha', c2: 'Beta' }, onSelect: () => {} }))
    assert.match(html, /Holiday post/)
    assert.match(html, /Alpha/)
    assert.match(html, /Beta/)
    assert.match(html, /Posted/)
    assert.match(html, /Remaining/)
})