// Tick marks (Phase 10, owner only).
// Two kinds of saved values, both in the "checks" table:
//   - a sheet's "Tick boxes" switch (is the tick box shown on that sheet's cards?)
//   - a card's tick (visited / installed / done)
// Visitors never load or see any of this: loadChecks() is only called for the owner, and the
// database has no visitor access to the table at all. Nothing here ever deletes a row:
// switching off or unticking only changes the saved value.
import { supabase } from './supabase.js'

const sheetOn = new Map()   // sheet id -> switch is on
const ticks = new Map()     // card id  -> ticked
let ready = false

export const checksReady = () => ready
export const trackingOn = sheetId => sheetOn.get(sheetId) === true
export const isTicked = linkId => ticks.get(linkId) === true

export function clearChecks() {
  sheetOn.clear(); ticks.clear(); ready = false
}

// Reads every saved row (the database only returns your own). If this fails, the feature stays
// hidden for the whole visit, so a half-loaded state can never be shown or saved over.
export async function loadChecks() {
  clearChecks()
  const { data, error } = await supabase.from('checks').select('sheet_id, link_id, is_on')
  if (error || !data) {
    console.error('[urlmgr] checks load error', error)
    return false
  }
  data.forEach(r => {
    if (r.sheet_id) sheetOn.set(r.sheet_id, r.is_on === true)
    else if (r.link_id) ticks.set(r.link_id, r.is_on === true)
  })
  ready = true
  return true
}

// The in-memory value changes at once (so the screen can follow immediately); if the save fails
// it is put back and false is returned.
async function save(map, key, column, on) {
  const before = map.get(key)
  map.set(key, on)
  const { error } = await supabase.from('checks').upsert({ [column]: key, is_on: on }, { onConflict: column })
  if (error) {
    console.error('[urlmgr] checks save error', error)
    if (before === undefined) map.delete(key)
    else map.set(key, before)
    return false
  }
  return true
}

export const setTracking = (sheetId, on) => save(sheetOn, sheetId, 'sheet_id', on)
export const setTicked = (linkId, on) => save(ticks, linkId, 'link_id', on)
