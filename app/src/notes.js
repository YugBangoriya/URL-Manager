// Notepads: one per sheet and per folder. Saved to the "notes" table and synced live.
import { supabase } from './supabase.js'

const notes = new Map()      // sheet or folder id -> saved row
const drafts = new Map()     // typed but not yet saved
const inflight = new Map()   // being saved right now
const conflicts = new Map()  // changed elsewhere while you were typing (null = deleted)
const timers = new Map()
const pads = new Map()       // one on-screen notepad per id, reused across redraws
const closed = new Set()
let viewer = null, ready = false, channel = null, ask = null

const keyOf = row => row.sheet_id || row.folder_id
export const notesReady = () => ready
export const hasDrafts = () => drafts.size > 0
export const noteText = id => drafts.get(id) ?? (notes.get(id)?.content || undefined)
export const hasNotes = ids => ids.some(id => noteText(id))

export async function initNotes(isViewer, confirmFn) {
  ask = confirmFn
  if (isViewer !== viewer) {
    viewer = isViewer; ready = false
    ;[notes, drafts, inflight, conflicts, pads].forEach(m => m.clear())
    if (channel) { supabase.removeChannel(channel); channel = null }
    if (!viewer) {
      channel = supabase.channel('notes')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, p => {
          if (p.eventType !== 'DELETE') return onRemote(p.new)
          notes.forEach((n, k) => { if (n.id === p.old.id) onRemoved(k) })
        })
        .subscribe(status => { if (status === 'SUBSCRIBED') refreshNotes() })
    }
  }
  await refreshNotes()
}

export async function refreshNotes() {
  const known = [...notes.keys()]
  const { data, error } = await supabase.from('notes').select('*')
  if (error) return
  ready = true
  const seen = new Set(data.map(keyOf))
  data.forEach(onRemote)
  known.forEach(k => { if (!seen.has(k)) onRemoved(k) })
  pads.forEach((_, k) => paint(k))
  drafts.forEach((_, k) => schedule(k))
}

function onRemote(row) {
  const k = keyOf(row), n = notes.get(k), d = drafts.get(k)
  if (inflight.get(k) === row.content) return
  if (n && n.id === row.id && row.version <= n.version) return
  if (d !== undefined && d !== row.content && row.content !== n?.content) conflicts.set(k, row)
  else { notes.set(k, row); if (d === row.content) drafts.delete(k) }
  paint(k)
}

function onRemoved(k) {
  if (!notes.has(k)) return
  if (drafts.has(k)) conflicts.set(k, null)
  else notes.delete(k)
  paint(k)
}

const write = (n, fields) => supabase.from('notes')
  .update({ ...fields, version: n.version + 1 })
  .eq('id', n.id).eq('version', n.version).select().maybeSingle()

function schedule(k) {
  clearTimeout(timers.get(k))
  timers.set(k, setTimeout(() => save(k), 900))
}

async function save(k) {
  clearTimeout(timers.get(k))
  const n = notes.get(k), d = drafts.get(k)
  if (!n || d === undefined || conflicts.has(k) || inflight.has(k)) return
  inflight.set(k, d); say(k, 'Saving…')
  const { data, error } = await write(n, { content: d })
  inflight.delete(k)
  if (error) return say(k, 'Not saved')
  if (!data) return refreshNotes()  // changed on another device: compare first
  notes.set(k, data)
  if (drafts.get(k) === d) { drafts.delete(k); say(k, 'Saved') } else schedule(k)
}

export const flushNotes = () => Promise.all([...drafts.keys()].map(save))

async function add(kind, k) {
  const { data, error } = await supabase.from('notes').insert({ [kind + '_id']: k }).select().single()
  if (error) { await refreshNotes(); if (!notes.has(k)) say(k, 'Could not add. Try again.') ; return }
  notes.set(k, data); closed.delete(k); paint(k)
}

function say(k, text) {
  pads.get(k)?.querySelectorAll('.note-status').forEach(s => { s.textContent = text })
}

export function notepad(kind, k) {
  if (pads.has(k)) { paint(k); return pads.get(k) }
  const el = document.createElement('div')
  el.className = 'note'; el.dataset.kind = kind
  el.innerHTML = `
    <button class="note-add">+ Add notepad</button><span class="note-status"></span>
    <div class="note-box">
      <div class="note-head">
        <button class="note-title"></button><span class="note-status"></span>
        <label class="note-vis"><input type="checkbox"> Visible to visitors</label>
        <button class="note-del">Delete notepad</button>
      </div>
      <div class="note-conflict">
        <p></p><textarea readonly aria-label="Version from the other device"></textarea>
        <button class="btn btn-ghost" data-a="mine">Keep mine</button>
        <button class="btn btn-ghost" data-a="theirs">Use the other</button>
      </div>
      <textarea class="note-text" maxlength="20000" placeholder="Write here…" aria-label="Notepad"></textarea>
    </div>`
  const q = s => el.querySelector(s)
  q('.note-add').onclick = () => add(kind, k)
  q('.note-title').onclick = () => { closed.has(k) ? closed.delete(k) : closed.add(k); paint(k) }
  q('.note-text').oninput = e => { drafts.set(k, e.target.value); say(k, ''); schedule(k) }
  q('.note-text').onblur = () => save(k)
  q('.note-vis input').onchange = async e => {
    const { data } = await write(notes.get(k), { visible_to_visitors: e.target.checked })
    if (data) { notes.set(k, data); paint(k) }
    else { say(k, 'Not saved'); await refreshNotes(); paint(k) }
  }
  q('.note-del').onclick = () => ask('Delete Notepad', 'This note will be permanently removed.', async () => {
    const { error } = await supabase.from('notes').delete().eq('id', notes.get(k).id)
    if (error) return say(k, 'Not deleted')
    ;[notes, drafts, conflicts].forEach(m => m.delete(k)); paint(k)
  })
  q('[data-a="mine"]').onclick = async () => {
    const other = conflicts.get(k), mine = drafts.get(k)
    conflicts.delete(k)
    if (other) notes.set(k, other)
    else { notes.delete(k); await add(kind, k); drafts.set(k, mine) }
    save(k); paint(k)
  }
  q('[data-a="theirs"]').onclick = () => {
    const other = conflicts.get(k)
    conflicts.delete(k); drafts.delete(k)
    other ? notes.set(k, other) : notes.delete(k)
    paint(k)
  }
  pads.set(k, el); paint(k)
  return el
}

function paint(k) {
  const el = pads.get(k)
  if (!el) return
  const q = s => el.querySelector(s)
  const n = notes.get(k), shown = ready && n && (!viewer || n.content)
  q('.note-add').hidden = viewer || !ready || !!n
  el.querySelector(':scope > .note-status').hidden = !!n
  q('.note-box').hidden = !shown
  el.hidden = !shown && (viewer || !ready)
  if (!shown) return
  const open = !closed.has(k), text = q('.note-text')
  q('.note-title').textContent = (open ? '▾' : '▸') + ' Notepad'
  q('.note-vis').hidden = q('.note-del').hidden = viewer
  q('.note-vis input').checked = n.visible_to_visitors
  text.hidden = !open
  text.readOnly = viewer
  const value = drafts.get(k) ?? n.content
  if (text.value !== value) text.value = value
  q('.note-conflict').hidden = !conflicts.has(k)
  if (conflicts.has(k)) {
    const other = conflicts.get(k)
    q('.note-conflict p').textContent = other
      ? 'Changed on another device. Their version is below, yours is underneath.'
      : 'Deleted on another device. Your unsaved text is underneath.'
    q('.note-conflict textarea').hidden = !other
    q('.note-conflict textarea').value = other?.content ?? ''
  }
}

window.addEventListener('focus', () => { if (viewer !== null) refreshNotes() })
window.addEventListener('online', () => { if (viewer !== null) refreshNotes() })
window.addEventListener('beforeunload', e => { if (drafts.size) { e.preventDefault(); e.returnValue = '' } })
