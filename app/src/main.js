/**
 * main.js — URL Manager Phase 6
 * Architecture: auth state → load Supabase data → in-memory state → render
 *
 * Admin mode  : authenticated user sees all sheets + full CRUD
 * Viewer mode : unauthenticated, sees only public sheets, read-only
 *
 * The render functions are synchronous (they work from in-memory state).
 * Async Supabase calls update state then call renderAll().
 */

import { supabase } from './supabase.js'
import { signInWithPassword, signInWithMagicLink, signOut, getSession, onAuthChange } from './auth.js'
import { moveLink } from './db.js'
import { fullAddress } from './links.js'
import { initNotes, notepad, noteText, hasNotes, notesReady, hasDrafts, flushNotes } from './notes.js'
import { checksReady, trackingOn, isTicked, setTracking, setTicked, loadChecks, clearChecks } from './checks.js'
import {
  loadAllData,
  createSheet, renameSheet, deleteSheet, updateSheetOrder, touchSheet, setSheetPublic,
  createFolder, renameFolder, deleteFolder, updateFolderCollapsed, updateFolderOrder,
  createLink, updateLink, deleteLink, updateLinkOrder,
  importSheetTree
} from './db.js'


// ══════════════════════════════════════════════════════════════════════
// GLOBAL STATE
// ══════════════════════════════════════════════════════════════════════

let state = {
  sheets: [],         // Full tree loaded from Supabase
  settings: {
    // Theme and active sheet are per-device prefs — localStorage is fine
    theme: localStorage.getItem('urlmgr_theme') || 'dark',
    activeSheetId: localStorage.getItem('urlmgr_active') || null
  }
}

let currentUser = null    // Supabase user object or null
let isViewer = true    // true = not authenticated
let _switchingSheet = false   // Phase 5 micro-animation flag
let searchTimer = null    // Debounce handle for search

// Drag state
let dragId = null
let folderDragId = null
let folderDragSheetId = null
let linkDragId = null
let linkDragFolderId = null

// The "Unsorted links" box is a folder with this reserved name (no database change)
const UNSORTED = '__unsorted__'
const UNSORTED_LABEL = 'Unsorted links'
// Sidebar: show only the open sheet (remembered on this device)
let sheetsCollapsed = localStorage.getItem('urlmgr_sheets_collapsed') === '1'
const isUnsorted = fo => fo.name === UNSORTED
const realFolders = sheet => sheet.folders.filter(f => !isUnsorted(f))
let currentFolderId = null    // Phase 8: folder currently in view (chip + sidebar highlight)
let _folderObserver = null     // Phase 8: watches which folder section is in view
let _firstPaint = true         // Phase 8: entrance animation only on first paint and sheet switches


// ══════════════════════════════════════════════════════════════════════
// UTILITIES  (identical to Phase 1–5)
// ══════════════════════════════════════════════════════════════════════

function isoToday() {
  const d = new Date()
  const yy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

function fmtDate(iso) {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${d} ${MON[+m - 1] ?? ''} ${y}`
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": "&#39;" }[c])
  )
}


// ══════════════════════════════════════════════════════════════════════
// STATE HELPERS
// ══════════════════════════════════════════════════════════════════════

const orderedSheets = () => [...state.sheets].sort((a, b) => a.order - b.order)

const activeSheet = () =>
  state.sheets.find(s => s.id === state.settings.activeSheetId) ??
  state.sheets[0] ??
  null

function setActiveSheet(id) {
  state.settings.activeSheetId = id
  localStorage.setItem('urlmgr_active', id)
}


// ══════════════════════════════════════════════════════════════════════
// DATA LOADING
// ══════════════════════════════════════════════════════════════════════

async function loadData() {
  await initNotes(isViewer, showConfirm)
  // Tick marks are owner only: a visitor's page never even asks for them
  if (isViewer) clearChecks()
  else await loadChecks()
  const { data, error } = await loadAllData(!isViewer)
  if (error) {
    console.error('[urlmgr] loadData error', error)
    return
  }
  state.sheets = data ?? []

  // Validate that the remembered active sheet still exists
  if (!state.sheets.find(s => s.id === state.settings.activeSheetId)) {
    const first = orderedSheets()[0]
    if (first) setActiveSheet(first.id)
    else state.settings.activeSheetId = null
  }
}


// ══════════════════════════════════════════════════════════════════════
// SVG ICON STRINGS
// ══════════════════════════════════════════════════════════════════════

const SVG_CHEVRON = `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="2 4 6 8 10 4"/></svg>`
const SVG_DOTS = `<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><circle cx="3.5" cy="2.5" r="1.1"/><circle cx="3.5" cy="6" r="1.1"/><circle cx="3.5" cy="9.5" r="1.1"/><circle cx="8.5" cy="2.5" r="1.1"/><circle cx="8.5" cy="6" r="1.1"/><circle cx="8.5" cy="9.5" r="1.1"/></svg>`
const SVG_TRASH = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 5 13 5"/><path d="M6 5V3h4v2"/><path d="M5 5l.9 8.5h4.2L11 5"/></svg>`
const SVG_COPY = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="5" width="8" height="9" rx="1.5"/><path d="M10 5V3.5A1.5 1.5 0 0 0 8.5 2H4A1.5 1.5 0 0 0 2.5 3.5V10A1.5 1.5 0 0 0 4 11.5H5"/></svg>`
const SVG_CHECK = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="2 8 6 12 14 4"/></svg>`
const SVG_PLUS = `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="6" y1="1" x2="6" y2="11"/><line x1="1" y1="6" x2="11" y2="6"/></svg>`
const SVG_SUN = `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2.8"/><line x1="8" y1="1" x2="8" y2="2.6"/><line x1="8" y1="13.4" x2="8" y2="15"/><line x1="1" y1="8" x2="2.6" y2="8"/><line x1="13.4" y1="8" x2="15" y2="8"/><line x1="3.1" y1="3.1" x2="4.2" y2="4.2"/><line x1="11.8" y1="11.8" x2="12.9" y2="12.9"/><line x1="12.9" y1="3.1" x2="11.8" y2="4.2"/><line x1="4.2" y1="11.8" x2="3.1" y2="12.9"/></svg>`
const SVG_MOON = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 10.5A6 6 0 0 1 5.5 2.5a6.1 6.1 0 1 0 8 8Z"/></svg>`
const SVG_EXPORT = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 11v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2"/><polyline points="5 7.5 8 10.5 11 7.5"/><line x1="8" y1="2" x2="8" y2="10.5"/></svg>`
const SVG_IMPORT = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 11v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2"/><polyline points="5 4.5 8 1.5 11 4.5"/><line x1="8" y1="11" x2="8" y2="1.5"/></svg>`
const SVG_PDF = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 1.5H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5z"/><polyline points="9.5 1.5 9.5 5 13 5"/><line x1="5.5" y1="8.5" x2="10.5" y2="8.5"/><line x1="5.5" y1="11" x2="10.5" y2="11"/></svg>`
const SVG_LOGOUT = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3H3a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h3"/><polyline points="11 11 14 8 11 5"/><line x1="14" y1="8" x2="6" y2="8"/></svg>`
const SVG_LOGIN = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3h3a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-3"/><polyline points="7 11 4 8 7 5"/><line x1="4" y1="8" x2="12" y2="8"/></svg>`
const SVG_GLOBE = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c-2 2-3 4-3 6s1 4 3 6M8 2c2 2 3 4 3 6s-1 4-3 6"/></svg>`
const SVG_PENCIL = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 14l1-3.5L11.5 2 14 4.5 5.5 13z"/><path d="M9.5 4l2.5 2.5"/></svg>`
const SVG_FOLDER = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 4.5A1.5 1.5 0 0 1 3 3h3.2l1.6 1.8H13A1.5 1.5 0 0 1 14.5 6.3V12A1.5 1.5 0 0 1 13 13.5H3A1.5 1.5 0 0 1 1.5 12Z"/></svg>`
const SVG_OPEN = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2H14v4.5"/><path d="M14 2 7.5 8.5"/><path d="M12 9.5V13a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3.5"/></svg>`
const SVG_LOCK = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="10" height="8" rx="1.5"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>`


// ══════════════════════════════════════════════════════════════════════
// CONFIRMATION DIALOG  (same pattern as Phase 1–5)
// ══════════════════════════════════════════════════════════════════════

function showConfirm(title, msg, onOk, opts = {}) {
  const okLabel = opts.okLabel ?? 'Delete'
  const okClass = opts.okClass ?? 'btn-danger'
  const el = document.createElement('div')
  el.className = 'dlg-overlay'
  el.tabIndex = -1
  el.innerHTML = `
    <div class="dlg-box" role="dialog" aria-modal="true">
      <div class="dlg-title">${title}</div>
      <div class="dlg-msg">${msg}</div>
      <div class="dlg-actions">
        <button class="btn ${okClass}" data-r="ok">${okLabel}</button>
        <button class="btn btn-ghost"  data-r="cancel">Cancel</button>
      </div>
    </div>`
  document.body.appendChild(el)
  el.focus()
  const close = () => el.remove()
  el.querySelector('[data-r="cancel"]').onclick = close
  el.querySelector('[data-r="ok"]').onclick = () => { close(); onOk() }
  el.addEventListener('click', e => { if (e.target === el) close() })
  el.addEventListener('keydown', e => { if (e.key === 'Escape') close() })
}

// One-button message dialog (used for import results and errors).
// title / msg are inserted as HTML, so callers must esc() any dynamic text.
function showNotice(title, msg) {
  const el = document.createElement('div')
  el.className = 'dlg-overlay'
  el.tabIndex = -1
  el.innerHTML = `
    <div class="dlg-box" role="dialog" aria-modal="true">
      <div class="dlg-title">${title}</div>
      <div class="dlg-msg">${msg}</div>
      <div class="dlg-actions">
        <button class="btn btn-accent" data-r="ok">OK</button>
      </div>
    </div>`
  document.body.appendChild(el)
  el.focus()
  const close = () => el.remove()
  el.querySelector('[data-r="ok"]').onclick = close
  el.addEventListener('click', e => { if (e.target === el) close() })
  el.addEventListener('keydown', e => { if (e.key === 'Escape') close() })
}


// ══════════════════════════════════════════════════════════════════════
// AUTH MODAL
// ══════════════════════════════════════════════════════════════════════

function showAuthModal() {
  const root = document.getElementById('auth-modal-root')
  if (root.querySelector('.dlg-overlay')) return  // already open

  const el = document.createElement('div')
  el.className = 'dlg-overlay'
  el.tabIndex = -1
  el.innerHTML = `
    <div class="dlg-box auth-dlg" role="dialog" aria-modal="true" aria-label="Login">
      <div class="dlg-title">Admin Login</div>
      <div id="auth-error" class="auth-error" style="display:none"></div>

      <div class="auth-field">
        <label for="auth-email">Email</label>
        <input id="auth-email" type="email" placeholder="you@example.com"
               autocomplete="email" spellcheck="false">
      </div>
      <div class="auth-field" id="auth-pw-wrap">
        <label for="auth-password">Password</label>
        <input id="auth-password" type="password" placeholder="••••••••"
               autocomplete="current-password">
      </div>

      <div class="dlg-actions auth-actions">
        <button class="btn btn-danger" id="btn-auth-submit">Login</button>
        <button class="btn btn-ghost"  id="btn-auth-cancel">Cancel</button>
      </div>

      <button class="auth-magic-link" id="btn-magic-link">
        Send a magic link instead
      </button>
    </div>`

  root.appendChild(el)
  el.querySelector('#auth-email').focus()

  let magicMode = false

  const showError = (msg) => {
    const err = el.querySelector('#auth-error')
    err.textContent = msg
    err.style.display = 'block'
  }

  const hideError = () => {
    el.querySelector('#auth-error').style.display = 'none'
  }

  // Toggle between password mode and magic-link mode
  el.querySelector('#btn-magic-link').addEventListener('click', () => {
    magicMode = !magicMode
    const pwWrap = el.querySelector('#auth-pw-wrap')
    const submit = el.querySelector('#btn-auth-submit')
    const magicBtn = el.querySelector('#btn-magic-link')
    pwWrap.style.display = magicMode ? 'none' : ''
    submit.textContent = magicMode ? 'Send Link' : 'Login'
    magicBtn.textContent = magicMode ? 'Use password instead' : 'Send a magic link instead'
    hideError()
  })

  // Submit handler — works for both modes
  el.querySelector('#btn-auth-submit').addEventListener('click', async () => {
    hideError()
    const email = el.querySelector('#auth-email').value.trim()
    const password = el.querySelector('#auth-password').value

    if (!email) { showError('Email is required.'); return }

    const submitBtn = el.querySelector('#btn-auth-submit')
    submitBtn.disabled = true
    submitBtn.textContent = magicMode ? 'Sending…' : 'Logging in…'

    if (magicMode) {
      const { error } = await signInWithMagicLink(email)
      if (error) {
        showError('Could not send link. Check your email address.')
        submitBtn.disabled = false
        submitBtn.textContent = 'Send Link'
      } else {
        el.querySelector('.dlg-box').innerHTML = `
          <div class="dlg-title">Link sent</div>
          <div class="dlg-msg">Check your email for a login link. Close this when done.</div>
          <div class="dlg-actions"><button class="btn btn-ghost" id="btn-magic-close">Close</button></div>`
        el.querySelector('#btn-magic-close').onclick = () => el.remove()
      }
    } else {
      if (!password) {
        showError('Password is required.')
        submitBtn.disabled = false
        submitBtn.textContent = 'Login'
        return
      }
      const { error } = await signInWithPassword(email, password)
      if (error) {
        showError('Incorrect email or password.')
        submitBtn.disabled = false
        submitBtn.textContent = 'Login'
      }
      // On success, onAuthChange fires → modal is removed there
    }
  })

  // Enter key submits
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter') el.querySelector('#btn-auth-submit').click()
    if (e.key === 'Escape') { e.preventDefault(); el.remove() }
  })

  el.querySelector('#btn-auth-cancel').onclick = () => el.remove()
  el.addEventListener('click', e => { if (e.target === el) el.remove() })
}

function closeAuthModal() {
  document.getElementById('auth-modal-root').innerHTML = ''
}


// ══════════════════════════════════════════════════════════════════════
// TOP BAR ACTIONS
// ══════════════════════════════════════════════════════════════════════

function initTopActions() {
  const bar = document.getElementById('top-actions')
  bar.innerHTML = ''

  // Desktop tools, top right (owner only): Export backup, Import backup.
  // Phones use the icon buttons below instead (this box is hidden there).
  const tools = document.getElementById('top-tools')
  tools.innerHTML = ''
  if (!isViewer) {
    const topTool = (label, icon, title, onClick) => {
      const b = document.createElement('button')
      b.className = 'top-tool'; b.title = title; b.setAttribute('aria-label', label)
      const l = document.createElement('span'); l.className = 'top-tool-label'; l.textContent = label
      const i = document.createElement('span'); i.className = 'top-tool-ico'; i.innerHTML = icon
      b.append(l, i)
      b.addEventListener('click', onClick)
      tools.appendChild(b)
    }
    topTool('Export backup', SVG_EXPORT, 'Export data as JSON', exportData)
    topTool('Import backup', SVG_IMPORT, 'Import a backup (adds it, replaces nothing)', importData)
    topTool('Export as PDF', SVG_PDF, 'Export sheets, folders and notepads as a PDF', exportPdf)
  }

  if (!isViewer) {
    // Export button (admin only)
    const expBtn = document.createElement('button')
    expBtn.className = 'tap-btn'
    expBtn.title = 'Export data as JSON'
    expBtn.innerHTML = SVG_EXPORT
    expBtn.addEventListener('click', exportData)

    // Import button (admin only): restores a backup by ADDING it, never replacing
    const impBtn = document.createElement('button')
    impBtn.className = 'tap-btn'
    impBtn.title = 'Import a backup (adds it, replaces nothing)'
    impBtn.innerHTML = SVG_IMPORT
    impBtn.addEventListener('click', importData)

    // PDF export button (admin only)
    const pdfBtn = document.createElement('button')
    pdfBtn.className = 'tap-btn'
    pdfBtn.title = 'Export as PDF'
    pdfBtn.innerHTML = SVG_PDF
    pdfBtn.addEventListener('click', exportPdf)

    // Logout button
    const outBtn = document.createElement('button')
    outBtn.className = 'tap-btn'
    outBtn.title = 'Logout'
    outBtn.innerHTML = SVG_LOGOUT
    outBtn.addEventListener('click', async () => {
      await logout()
      // onAuthChange handles the rest
    })

    bar.append(expBtn, impBtn, pdfBtn, outBtn)
  } else {
    // Login button (viewer mode)
    const inBtn = document.createElement('button')
    inBtn.className = 'tap-btn'
    inBtn.title = 'Admin Login'
    inBtn.innerHTML = SVG_LOGIN
    inBtn.addEventListener('click', showAuthModal)
    bar.appendChild(inBtn)
  }

  // Theme toggle — always visible
  const themeBtn = document.createElement('button')
  themeBtn.id = 'btn-theme'
  themeBtn.className = 'tap-btn'
  const startsLight = document.body.classList.contains('light')
  themeBtn.innerHTML = startsLight ? SVG_MOON : SVG_SUN
  themeBtn.title = startsLight ? 'Switch to dark mode' : 'Switch to light mode'
  themeBtn.addEventListener('click', toggleTheme)
  bar.appendChild(themeBtn)
}


// ══════════════════════════════════════════════════════════════════════
// VIEWER BANNER
// ══════════════════════════════════════════════════════════════════════

function syncViewerBanner() {
  const banner = document.getElementById('viewer-banner')
  banner.style.display = isViewer ? 'flex' : 'none'
  document.getElementById('btn-banner-login').onclick = showAuthModal
  // Shift main area down when banner is visible
  document.getElementById('main-area').classList.toggle('has-banner', isViewer)
  document.getElementById('top-bar').classList.toggle('has-banner', isViewer)
  document.getElementById('tab-bar').classList.toggle('has-banner', isViewer)
}


// ══════════════════════════════════════════════════════════════════════
// THEME TOGGLE
// ══════════════════════════════════════════════════════════════════════

// The sidebar's theme switch is ON while the light theme is active.
function syncThemeSwitches() {
  const light = document.body.classList.contains('light')
  document.querySelectorAll('.theme-switch').forEach(sw => sw.classList.toggle('on', light))
  document.querySelectorAll('.sb-theme').forEach(b => b.setAttribute('aria-checked', String(light)))
}

function toggleTheme() {
  const isNowLight = document.body.classList.toggle('light')
  state.settings.theme = isNowLight ? 'light' : 'dark'
  localStorage.setItem('urlmgr_theme', state.settings.theme)
  syncThemeSwitches()
  const btn = document.getElementById('btn-theme')
  if (!btn) return
  btn.innerHTML = isNowLight ? SVG_MOON : SVG_SUN
  btn.title = isNowLight ? 'Switch to dark mode' : 'Switch to light mode'
}


// ══════════════════════════════════════════════════════════════════════
// EXPORT  (admin only — works from in-memory state)
// ══════════════════════════════════════════════════════════════════════

// Save any unsaved notes before logging out
async function logout() {
  await flushNotes()
  if (!hasDrafts()) return signOut()
  showConfirm('Unsaved notes', 'Some notes are not saved and will be lost if you log out.', () => signOut(), { okLabel: 'Log out' })
}

function exportData() {
  const missing = [!notesReady() && 'notes', !checksReady() && 'tick marks'].filter(Boolean).join(' and ')
  if (missing) showConfirm(`Backup without ${missing}`, `${missing[0].toUpperCase() + missing.slice(1)} could not be loaded, so this backup does not include them.`, () => {}, { okLabel: 'OK' })
  const withTicks = checksReady()   // the switch of each sheet and the ticked cards travel with the backup
  const sheets = state.sheets.map(s => ({
    ...s,
    note: noteText(s.id),
    ...(withTicks ? { tick_boxes: trackingOn(s.id) } : {}),
    folders: s.folders.map(f => ({
      ...f,
      note: noteText(f.id),
      ...(withTicks ? { links: f.links.map(l => (isTicked(l.id) ? { ...l, ticked: true } : l)) } : {})
    }))
  }))
  const d = new Date()
  const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const payload = JSON.stringify({ exported_at: new Date().toISOString(), sheets }, null, 2)
  const blob = new Blob([payload], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: `url-manager-${ds}.json`, style: 'display:none' })
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

// ══════════════════════════════════════════════════════════════════════
// EXPORT AS PDF  (Phase 10, owner only)
// Hands a plain copy of what is on screen to src/pdf.js, which shows the picker and builds
// the file. That file (and the two PDF libraries) load only when this button is clicked.
// Read-only: nothing here writes to the database.
// ══════════════════════════════════════════════════════════════════════

async function exportPdf() {
  if (isViewer) return
  await flushNotes()
  const note = id => (notesReady() ? noteText(id) : undefined)
  const byOrder = (a, b) => a.order - b.order
  const sheets = orderedSheets().map(s => ({
    id: s.id,
    name: s.name,
    note: note(s.id),
    folders: [...s.folders].sort(byOrder).map(f => ({
      id: f.id,
      name: isUnsorted(f) ? UNSORTED_LABEL : f.name,
      note: isUnsorted(f) ? undefined : note(f.id),
      links: [...f.links].sort(byOrder).map(l => ({ name: l.name || '', url: l.url || '', description: l.description || '' }))
    }))
  }))
  try {
    const { openPdfExport } = await import('./pdf.js')
    openPdfExport({ sheets, activeSheetId: activeSheet()?.id, notesReady: notesReady(), owner: 'Yug Bangoriya' })
  } catch (err) {
    console.error('PDF tools failed to load', err)
    showNotice('Export as PDF', 'The PDF tools could not be loaded. Check your connection and try again.')
  }
}

// ══════════════════════════════════════════════════════════════════════
// IMPORT: restore from an exported .json file
// ADDITIVE ONLY. Imported sheets are added as NEW private sheets at the end
// of the tab bar. Nothing that already exists is updated, replaced or deleted.
// Accepts exports from this version and from the original single-file version.
// ══════════════════════════════════════════════════════════════════════

const IMPORT_LIMITS = {
  fileBytes: 5 * 1024 * 1024,
  sheets: 100, folders: 1000, links: 10000,
  name: 1000, url: 8000, description: 20000
}
let _importing = false

// Text field: strings (and numbers) are fine, anything else means a damaged file
function importText(v, max, what) {
  if (v == null) return ''
  if (typeof v === 'number') v = String(v)
  if (typeof v !== 'string') throw new Error(`${what} is not in the expected format.`)
  if (v.length > max) throw new Error(`${what} is unusually long (over ${max} characters).`)
  return v
}

// Keep the original order (falls back to file position when a number is missing)
function byOrder(list) {
  return list
    .map((x, i) => ({ x, i, o: Number.isFinite(Number(x && x.order)) && x.order !== null && x.order !== '' ? Number(x.order) : i }))
    .sort((a, b) => a.o - b.o || a.i - b.i)
    .map(e => e.x)
}

// Turn the raw file text into a clean { sheets, totals } or throw a readable Error.
// Only known fields are read; everything else in the file is ignored.
function parseImport(text) {
  const L = IMPORT_LIMITS
  let raw
  try { raw = JSON.parse(text) } catch (_) {
    throw new Error('This file is not valid JSON, so it cannot be a URL Manager export.')
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sheets)) {
    throw new Error('This file does not look like a URL Manager export (no list of sheets found).')
  }
  if (raw.sheets.length > L.sheets) throw new Error(`This file has more than ${L.sheets} sheets.`)

  let folderCount = 0, linkCount = 0
  const sheets = byOrder(raw.sheets).map((sh, si) => {
    if (!sh || typeof sh !== 'object') throw new Error(`Sheet ${si + 1} is not in the expected format.`)
    const name = importText(sh.name, L.name, `The name of sheet ${si + 1}`).trim() || 'Untitled sheet'
    const fl = sh.folders == null ? [] : sh.folders
    if (!Array.isArray(fl)) throw new Error(`The folders of "${name}" are not in the expected format.`)

    const folders = byOrder(fl).map((fo, fi) => {
      if (!fo || typeof fo !== 'object') throw new Error(`Folder ${fi + 1} in "${name}" is not in the expected format.`)
      const fname = importText(fo.name, L.name, `A folder name in "${name}"`).trim() || 'New Folder'
      const ll = fo.links == null ? [] : fo.links
      if (!Array.isArray(ll)) throw new Error(`The links in folder "${fname}" are not in the expected format.`)

      const links = byOrder(ll).map(l => {
        if (!l || typeof l !== 'object') throw new Error(`A link in folder "${fname}" is not in the expected format.`)
        linkCount++
        return {
          name: importText(l.name, L.name, `A link name in "${fname}"`).trim(),
          url: importText(l.url, L.url, `A link URL in "${fname}"`).trim(),
          description: importText(l.description, L.description, `A link description in "${fname}"`),
          ticked: l.ticked === true
        }
      })
      folderCount++
      const note = importText(fo.note, L.description, `A note in "${fname}"`)
      return { name: fname, note, collapsed: fo.collapsed === true, links }
    })
    const note = importText(sh.note, L.description, `The note of "${name}"`)
    return { name, note, folders, tickBoxes: sh.tick_boxes === true }
  })

  if (folderCount > L.folders) throw new Error(`This file has more than ${L.folders} folders.`)
  if (linkCount > L.links) throw new Error(`This file has more than ${L.links} links.`)
  return { sheets, totals: { sheets: sheets.length, folders: folderCount, links: linkCount } }
}

// Imported sheets never share a name with an existing (or earlier imported) sheet
function uniqueSheetName(name, taken) {
  const has = n => taken.has(n.toLowerCase())
  let out = name
  if (has(out)) {
    out = `${name} (imported)`
    for (let n = 2; has(out); n++) out = `${name} (imported ${n})`
  }
  taken.add(out.toLowerCase())
  return out
}

// Small progress box shown while rows are being added
function showProgress() {
  const el = document.createElement('div')
  el.className = 'dlg-overlay'
  el.innerHTML = `
    <div class="dlg-box" role="status" aria-live="polite">
      <div class="dlg-title">Importing…</div>
      <div class="dlg-msg" data-r="msg" style="margin-bottom:0"></div>
    </div>`
  document.body.appendChild(el)
  const msg = el.querySelector('[data-r="msg"]')
  return { set: t => { msg.textContent = t }, close: () => el.remove() }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

async function runImport(parsed) {
  if (_importing || isViewer) return
  _importing = true
  const progress = showProgress()
  const taken = new Set(state.sheets.map(s => String(s.name).toLowerCase()))
  let order = state.sheets.reduce((mx, s) => Math.max(mx, Number(s.order) || 0), -1) + 1
  let done = 0, folders = 0, links = 0, failure = null

  for (const sheet of parsed.sheets) {
    const name = uniqueSheetName(sheet.name, taken)
    progress.set(`Sheet ${done + 1} of ${parsed.sheets.length}: ${name}`)
    let res
    try { res = await importSheetTree({ ...sheet, name }, order++) }
    catch (e) { res = { data: null, error: e } }
    if (res.error || !res.data) {
      failure = { name, message: (res.error && res.error.message) || 'Unknown error', partial: !!res.sheetId }
      break
    }
    done++; folders += res.data.folders; links += res.data.links
  }

  // Reload from the database so the screen shows exactly what was saved
  await loadData()
  renderAll()
  progress.close()
  _importing = false

  const total = parsed.sheets.length
  if (!failure) {
    showNotice('Import complete',
      `Added ${plural(done, 'sheet')}, ${plural(folders, 'folder')} and ${plural(links, 'link')}.<br><br>` +
      `They are private and sit at the end of your tabs. Your existing data was not changed.`)
  } else {
    showNotice('Import stopped',
      `${done} of ${total} sheets were imported before an error: ${esc(failure.message)}<br><br>` +
      (failure.partial
        ? `"${esc(failure.name)}" may be incomplete, so it was renamed with an [incomplete] prefix. Check it, then delete it or import again.<br><br>`
        : '') +
      `Your existing data was not changed.`)
  }
}

// Reads the chosen file, validates it, then asks for confirmation. No data is touched until confirmed.
function handleImportFile(file) {
  if (file.size > IMPORT_LIMITS.fileBytes) {
    showNotice('Import failed', 'This file is larger than 5 MB, which is far more than a URL Manager export needs.')
    return
  }
  const reader = new FileReader()
  reader.onerror = () => showNotice('Import failed', 'The file could not be read.')
  reader.onload = () => {
    let parsed
    try { parsed = parseImport(String(reader.result)) }
    catch (e) { showNotice('Import failed', `${esc(e.message)}<br><br>Nothing was changed.`); return }

    const t = parsed.totals
    if (!t.sheets) { showNotice('Nothing to import', 'This file contains no sheets.<br><br>Nothing was changed.'); return }
    showConfirm('Import Backup',
      `Add ${plural(t.sheets, 'sheet')} (${plural(t.folders, 'folder')}, ${plural(t.links, 'link')}) from "${esc(file.name)}"?<br><br>` +
      `Your existing data stays exactly as it is. Nothing is replaced or deleted. ` +
      `Imported sheets are added at the end of your tabs and start out private.`,
      () => runImport(parsed),
      { okLabel: 'Import', okClass: 'btn-accent' })
  }
  reader.readAsText(file)
}

function importData() {
  if (isViewer) return
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json,application/json'
  input.style.display = 'none'
  input.addEventListener('change', () => {
    const file = input.files && input.files[0]
    input.remove()
    if (file) handleImportFile(file)
  })
  input.addEventListener('cancel', () => input.remove())
  document.body.appendChild(input)
  input.click()
}


// ══════════════════════════════════════════════════════════════════════
// SHEET CRUD
// ══════════════════════════════════════════════════════════════════════

async function activateSheet(id) {
  _switchingSheet = true
  setActiveSheet(id)
  renderAll()
  _switchingSheet = false
}

async function addSheet(name) {
  name = name.trim()
  if (!name) return
  const maxOrder = state.sheets.reduce((m, s) => Math.max(m, s.order), -1)
  const { data, error } = await createSheet(name, maxOrder + 1)
  if (error || !data) return
  data.folders = []
  state.sheets.push(data)
  setActiveSheet(data.id)
  renderAll()
}

async function doRenameSheet(id, name) {
  name = name.trim()
  const sh = state.sheets.find(s => s.id === id)
  if (!sh) return
  // Empty or unchanged name: no database write, no last-edit bump.
  // Re-render so the tab goes back from the input to the normal label.
  if (!name || name === sh.name) { renderTabs(); return }
  const { error } = await renameSheet(id, name)
  // Save failed: restore the old name instead of leaving the input stuck on screen
  if (error) { renderTabs(); return }
  sh.name = name
  sh.last_edit_date = isoToday()
  renderAll()
}

async function doDeleteSheet(id) {
  if (isViewer) return
  const idx = state.sheets.findIndex(s => s.id === id)
  if (idx < 0) return
  const sh = state.sheets[idx]
  const msg = sh.folders.some(f => !isUnsorted(f) || f.links.length)
    ? `"${esc(sh.name)}" contains folders and links. Delete everything?`
    : `Delete the sheet "${esc(sh.name)}"?`
  const warn = hasNotes([sh.id, ...sh.folders.map(f => f.id)]) ? ' Its notes are removed for good.' : ''
  showConfirm('Delete Sheet', msg + warn, async () => {
    const { error } = await deleteSheet(id)
    if (error) return
    state.sheets.splice(idx, 1)
    if (!state.sheets.length) {
      // Create a fresh default sheet if the last one was deleted
      await addSheet('My Links')
      return
    }
    if (state.settings.activeSheetId === id) {
      setActiveSheet(orderedSheets()[0].id)
    }
    renderAll()
  })
}

async function doToggleSheetPublic(id) {
  const sh = state.sheets.find(s => s.id === id)
  if (!sh) return
  const { error } = await setSheetPublic(id, !sh.is_public)
  if (error) return
  sh.is_public = !sh.is_public
  sh.last_edit_date = isoToday()
  renderTabs()
}


// ══════════════════════════════════════════════════════════════════════
// FOLDER CRUD
// ══════════════════════════════════════════════════════════════════════

async function addFolder() {
  const sh = activeSheet()
  if (!sh || isViewer) return
  const maxOrder = sh.folders.reduce((m, f) => Math.max(m, f.order), -1)
  const { data, error } = await createFolder(sh.id, 'New Folder', maxOrder + 1)
  if (error || !data) return
  data.links = []
  sh.folders.push(data)
  sh.last_edit_date = isoToday()
  renderMain()
  renderTabs()
  // Auto-open inline rename
  setTimeout(() => {
    const card = document.querySelector(`.folder-card[data-fid="${data.id}"]`)
    if (!card) return
    const nm = card.querySelector('.folder-name')
    if (nm) startFolderRename(card, sh.id, data.id, nm)
  }, 20)
}

async function doRenameFolder(sheetId, folderId, name) {
  name = name.trim()
  if (!name) return
  const sh = state.sheets.find(s => s.id === sheetId)
  const fo = sh?.folders.find(f => f.id === folderId)
  if (!fo) return
  const { error } = await renameFolder(folderId, sheetId, name)
  if (error) return
  fo.name = name
  sh.last_edit_date = isoToday()
  renderTabs()
}

async function doDeleteFolder(sheetId, folderId) {
  const sh = state.sheets.find(s => s.id === sheetId)
  const fo = sh?.folders.find(f => f.id === folderId)
  if (!sh || !fo) return
  const msg = fo.links.length
    ? `"${esc(fo.name)}" contains ${fo.links.length} link${fo.links.length !== 1 ? 's' : ''}. Delete everything?`
    : `Delete the folder "${esc(fo.name)}"?`
  showConfirm('Delete Folder', msg + (hasNotes([fo.id]) ? ' Its notepad is removed for good.' : ''), async () => {
    const { error } = await deleteFolder(folderId, sheetId)
    if (error) return
    sh.folders = sh.folders.filter(f => f.id !== folderId)
    sh.last_edit_date = isoToday()
    renderMain()
    renderTabs()
  })
}

// Expand all / Collapse all for the open sheet
function setAllFolders(collapsed) {
  const sh = activeSheet()
  if (!sh || isViewer) return
  realFolders(sh).forEach(fo => {
    if (fo.collapsed === collapsed) return
    fo.collapsed = collapsed
    updateFolderCollapsed(fo.id, collapsed)
    document.querySelector(`.folder-card[data-fid="${fo.id}"]`)?.classList.toggle('collapsed', collapsed)
  })
}

async function doToggleFolder(sheetId, folderId) {
  const sh = state.sheets.find(s => s.id === sheetId)
  const fo = sh?.folders.find(f => f.id === folderId)
  if (!fo) return
  fo.collapsed = !fo.collapsed
  updateFolderCollapsed(folderId, fo.collapsed)  // fire-and-forget
  const card = document.querySelector(`.folder-card[data-fid="${folderId}"]`)
  if (card) card.classList.toggle('collapsed', fo.collapsed)
}

function startFolderRename(card, sheetId, folderId, nmEl) {
  if (card.querySelector('.folder-rename-inp')) return
  const inp = document.createElement('input')
  inp.type = 'text'
  inp.className = 'folder-rename-inp'
  inp.value = nmEl.textContent
  nmEl.replaceWith(inp)
  inp.focus(); inp.select()
  const opened = inp.value
  let done = false
  const commit = () => {
    if (done) return; done = true
    const val = inp.value.trim() || nmEl.textContent
    const changed = inp.value !== opened && val !== nmEl.textContent
    if (changed) doRenameFolder(sheetId, folderId, val)
    inp.replaceWith(nmEl)
    if (changed) nmEl.textContent = val
  }
  const cancel = () => { if (done) return; done = true; inp.replaceWith(nmEl) }
  inp.addEventListener('blur', commit)
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); commit() }
    if (e.key === 'Escape') { e.preventDefault(); cancel() }
  })
}


// ══════════════════════════════════════════════════════════════════════
// LINK CRUD
// ══════════════════════════════════════════════════════════════════════

async function addLink(sheetId, folderId) {
  if (isViewer) return
  const sh = state.sheets.find(s => s.id === sheetId)
  const fo = sh?.folders.find(f => f.id === folderId)
  if (!fo) return
  const maxOrder = fo.links.reduce((m, l) => Math.max(m, l.order), -1)
  const { data, error } = await createLink(folderId, sheetId, maxOrder + 1)
  if (error || !data) return
  fo.links.push(data)
  sh.last_edit_date = isoToday()
  renderMain()
  renderTabs()
  setTimeout(() => {
    const row = document.querySelector(`.link-row[data-lid="${data.id}"]`)
    const cell = row?.querySelector('.link-cell[data-field="name"]')
    if (row) row.scrollIntoView({ block: 'nearest' })
    if (cell) startCellEdit(cell, sheetId, folderId, data.id, 'name')
  }, 20)
}

async function doUpdateLink(sheetId, folderId, linkId, field, value) {
  if (isViewer) return
  const sh = state.sheets.find(s => s.id === sheetId)
  const fo = sh?.folders.find(f => f.id === folderId)
  const lk = fo?.links.find(l => l.id === linkId)
  if (!lk) return
  const { error } = await updateLink(linkId, sheetId, field, value)
  if (error) return
  lk[field] = value
  sh.last_edit_date = isoToday()
  const row = document.querySelector(`.link-row[data-lid="${linkId}"]`)
  const cell = row?.querySelector(`.link-cell[data-field="${field}"]`)
  if (cell) renderCellDisplay(cell, field, value)
  if (field === 'name') {
    const tile = row?.querySelector('.lk-tile')
    if (tile) tile.textContent = tileLetter(value)
  }
  if (field === 'url') {
    const openBtn = row?.querySelector('.lac-open')
    if (openBtn) syncOpenBtn(openBtn, value)
    const copyBtn = row?.querySelector('.lac-copy')
    if (copyBtn) {
      copyBtn.classList.toggle('lac-disabled', !value)
      copyBtn.title = value ? 'Copy URL' : 'No URL to copy'
    }
  }
  renderTabs()
}

async function doDeleteLink(sheetId, folderId, linkId) {
  if (isViewer) return
  const sh = state.sheets.find(s => s.id === sheetId)
  const fo = sh?.folders.find(f => f.id === folderId)
  const lk = fo?.links.find(l => l.id === linkId)
  if (!lk) return
  const label = lk.name ? `"${esc(lk.name)}"` : 'This link'
  showConfirm('Delete Link', `${label} will be permanently removed.`, async () => {
    const { error } = await deleteLink(linkId, sheetId)
    if (error) return
    fo.links = fo.links.filter(l => l.id !== linkId)
    sh.last_edit_date = isoToday()
    renderMain()
    renderTabs()
  })
}


// ══════════════════════════════════════════════════════════════════════
// CELL DISPLAY + INLINE EDITING
// ══════════════════════════════════════════════════════════════════════

// Only make a URL clickable when its scheme is safe. javascript:, data: and vbscript:
// are shown as plain text instead (stored data is never changed). Browsers ignore tabs,
// newlines and control characters inside a scheme, so those are stripped before checking.
function isSafeHref(value) {
  const compact = String(value).replace(/[\u0000-\u0020\u007f-\u009f]/g, '')
  return !/^(javascript|data|vbscript):/i.test(compact)
}

function renderCellDisplay(cell, field, value) {
  cell.innerHTML = ''
  const inner = document.createElement('div')
  inner.className = 'lc-inner' + (value ? '' : ' ph')
  // Phase 8: the URL is shown as text on the card (so a click can edit it later).
  // Opening a link will be a separate button; isSafeHref() decides whether it appears.
  inner.textContent = value || (field === 'name' ? 'Untitled' : field === 'url' ? 'URL not set' : 'No description')
  cell.appendChild(inner)
}

function startCellEdit(cell, sheetId, folderId, linkId, field) {
  if (isViewer) return
  if (cell.querySelector('.link-cell-inp')) return
  const sh = state.sheets.find(s => s.id === sheetId)
  const fo = sh?.folders.find(f => f.id === folderId)
  const lk = fo?.links.find(l => l.id === linkId)
  if (!lk) return
  const original = lk[field] || ''
  cell.innerHTML = ''
  const inp = Object.assign(document.createElement('input'), {
    type: 'text', className: 'link-cell-inp', value: original
  })
  cell.appendChild(inp)
  inp.focus(); inp.select()
  const opened = inp.value   // what the box holds before any typing
  let done = false
  const commit = () => {
    if (done) return; done = true
    const value = inp.value.trim()
    // Nothing changed: put the text back and save nothing
    if (inp.value === opened || value === original) { renderCellDisplay(cell, field, original); return }
    doUpdateLink(sheetId, folderId, linkId, field, value)
  }
  const cancel = () => { if (done) return; done = true; renderCellDisplay(cell, field, original) }
  inp.addEventListener('blur', commit)
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); inp.blur() }
    if (e.key === 'Escape') { e.preventDefault(); inp.removeEventListener('blur', commit); cancel() }
  })
}


// ══════════════════════════════════════════════════════════════════════
// CLIPBOARD
// ══════════════════════════════════════════════════════════════════════

function copyToClipboard(text, btn) {
  const showDone = () => {
    if (btn.classList.contains('copy-done')) return
    const before = btn.innerHTML
    btn.classList.add('copy-done')
    btn.innerHTML = SVG_CHECK + (btn.classList.contains('lk-item') ? '<span>Copied</span>' : '')
    setTimeout(() => { btn.classList.remove('copy-done'); btn.innerHTML = before }, 1500)
  }
  const fallback = () => {
    const ta = Object.assign(document.createElement('textarea'), {
      value: text, style: 'position:fixed;opacity:0;top:0;left:0'
    })
    document.body.appendChild(ta); ta.select()
    try { document.execCommand('copy') } catch (e) { }
    ta.remove()
  }
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(showDone).catch(() => { fallback(); showDone() })
  } else { fallback(); showDone() }
}


// ══════════════════════════════════════════════════════════════════════
// DRAG-TO-REORDER: TABS
// ══════════════════════════════════════════════════════════════════════

function onDragStart(e) {
  dragId = e.currentTarget.dataset.id
  e.currentTarget.classList.add('dragging')
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('text/plain', dragId)
}
function onDragOver(e) {
  if (!dragId) return
  e.preventDefault(); e.dataTransfer.dropEffect = 'move'
  document.querySelectorAll('.sheet-tab.drag-over').forEach(t => t.classList.remove('drag-over'))
  if (e.currentTarget.dataset.id !== dragId) e.currentTarget.classList.add('drag-over')
}
async function onDrop(e) {
  e.preventDefault()
  const src = e.dataTransfer.getData('text/plain')
  const tgt = e.currentTarget.dataset.id
  if (!src || src === tgt) return
  const sorted = orderedSheets()
  const si = sorted.findIndex(s => s.id === src)
  const ti = sorted.findIndex(s => s.id === tgt)
  if (si < 0 || ti < 0) return
  const [moved] = sorted.splice(si, 1)
  sorted.splice(ti, 0, moved)
  sorted.forEach((s, i) => {
    s.order = i
    updateSheetOrder(s.id, i)  // fire-and-forget
  })
  renderTabs()
}
function onDragEnd() {
  document.querySelectorAll('.sheet-tab').forEach(t => t.classList.remove('dragging', 'drag-over'))
  dragId = null
}


// ══════════════════════════════════════════════════════════════════════
// DRAG-TO-REORDER: FOLDERS
// ══════════════════════════════════════════════════════════════════════

function onFolderDragStart(e, sheetId, folderId) {
  folderDragId = folderId; folderDragSheetId = sheetId
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('text/plain', folderId)
  e.currentTarget.classList.add('dragging')
  e.stopPropagation()
}
function onFolderDragOver(e, row) {
  if (!folderDragId || folderDragId === row.dataset.fid) return
  e.preventDefault(); e.dataTransfer.dropEffect = 'move'
  document.querySelectorAll('.sb-folder.drag-over').forEach(r => r.classList.remove('drag-over'))
  row.classList.add('drag-over')
}
function onFolderDrop(e, sheetId, targetFolderId) {
  e.preventDefault()
  document.querySelectorAll('.sb-folder.drag-over').forEach(r => r.classList.remove('drag-over'))
  if (!folderDragId || folderDragId === targetFolderId || folderDragSheetId !== sheetId) return
  const sh = state.sheets.find(s => s.id === sheetId)
  if (!sh) return
  const sorted = [...sh.folders].sort((a, b) => a.order - b.order)
  const si = sorted.findIndex(f => f.id === folderDragId)
  const ti = sorted.findIndex(f => f.id === targetFolderId)
  if (si < 0 || ti < 0) return
  const [moved] = sorted.splice(si, 1)
  sorted.splice(ti, 0, moved)
  sorted.forEach((f, i) => { f.order = i; updateFolderOrder(f.id, i) })
  folderDragId = null
  renderMain()
  renderTabs()
}
function onFolderDragEnd() {
  document.querySelectorAll('.sb-folder').forEach(r => r.classList.remove('dragging', 'drag-over'))
  folderDragId = null
}


// ══════════════════════════════════════════════════════════════════════
// DRAG-TO-REORDER: LINKS
// ══════════════════════════════════════════════════════════════════════

// Phone dragging: press and hold the Drag button, then move the card
function enableTouchDrag(handle, card, linkId, folderId) {
  handle.addEventListener('contextmenu', e => e.preventDefault())
  handle.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return
    const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId
    let active = false, ghost = null, scrollDir = 0, target = null, scroller = null
    const holdTimer = setTimeout(() => {
      active = true
      navigator.vibrate?.(15)
      const r = card.getBoundingClientRect()
      ghost = card.cloneNode(true)
      ghost.classList.add('touch-ghost')
      ghost.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px`
      document.body.appendChild(ghost)
      card.classList.add('dragging')
      scroller = setInterval(() => {
        if (!scrollDir) return
        document.getElementById('main-area').scrollBy(0, scrollDir * 10)
        window.scrollBy(0, scrollDir * 10)
      }, 16)
    }, 250)
    const clearMarks = () => document.querySelectorAll('.link-drag-over, .link-drop-zone')
      .forEach(el => el.classList.remove('link-drag-over', 'link-drop-zone'))
    const onMove = ev => {
      if (!active) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) finish(false); return }
      ev.preventDefault()
      ghost.style.transform = `translate(${ev.clientX - x0}px, ${ev.clientY - y0}px)`
      clearMarks(); target = null
      const el = document.elementFromPoint(ev.clientX, ev.clientY)
      const zone = el?.closest('[data-drop-folder]')
      const over = el?.closest('.link-row[data-lid]')
      if (zone) {
        zone.classList.add('link-drop-zone')
        target = { sheet: zone.dataset.dropSheet, folder: zone.dataset.dropFolder, before: null }
      } else if (over && over.dataset.lid !== linkId) {
        over.classList.add('link-drag-over')
        const fid = over.closest('.folder-card').dataset.fid
        const sh = state.sheets.find(s => s.folders.some(f => f.id === fid))
        target = { sheet: sh.id, folder: fid, before: over.dataset.lid }
      }
      const r = document.getElementById('main-area').getBoundingClientRect()
      scrollDir = ev.clientY < r.top + 70 ? -1 : ev.clientY > r.bottom - 120 ? 1 : 0
    }
    const finish = drop => {
      clearTimeout(holdTimer); clearInterval(scroller)
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onCancel)
      ghost?.remove(); card.classList.remove('dragging'); clearMarks()
      if (active && drop && target) {
        linkDragId = linkId; linkDragFolderId = folderId
        onLinkDrop({ preventDefault() {} }, target.sheet, target.folder, target.before)
      }
      linkDragId = null
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    handle.setPointerCapture(pid)
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onCancel)
  })
}

function onLinkDragStart(e, folderId, linkId) {
  linkDragId = linkId; linkDragFolderId = folderId
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('text/plain', linkId)
  e.currentTarget.classList.add('dragging')
  e.stopPropagation()
}
function onLinkDragOver(e, row, folderId) {
  if (!linkDragId || linkDragId === row.dataset.lid) return
  e.preventDefault(); e.dataTransfer.dropEffect = 'move'
  document.querySelectorAll('.link-row').forEach(r => r.classList.remove('link-drag-over'))
  row.classList.add('link-drag-over')
}
function onLinkDrop(e, sheetId, folderId, targetLinkId) {
  e.preventDefault()
  document.querySelectorAll('.link-row').forEach(r => r.classList.remove('link-drag-over'))
  if (!linkDragId || linkDragId === targetLinkId) return
  if (linkDragFolderId !== folderId) {
    const id = linkDragId; linkDragId = null
    doMoveLink(id, sheetId, folderId, targetLinkId)
    return
  }
  const sh = state.sheets.find(s => s.id === sheetId)
  const fo = sh?.folders.find(f => f.id === folderId)
  if (!fo) return
  const sorted = [...fo.links].sort((a, b) => a.order - b.order)
  const si = sorted.findIndex(l => l.id === linkDragId)
  const ti = targetLinkId ? sorted.findIndex(l => l.id === targetLinkId) : sorted.length - 1
  if (si < 0 || ti < 0) return
  const [moved] = sorted.splice(si, 1)
  sorted.splice(ti, 0, moved)
  sorted.forEach((l, i) => { l.order = i; updateLinkOrder(l.id, i) })
  linkDragId = null
  renderMain()
}
function onLinkDragEnd() {
  document.querySelectorAll('.link-row').forEach(r => { r.classList.remove('link-drag-over', 'dragging'); r.draggable = false })
  linkDragId = null
}


// ══════════════════════════════════════════════════════════════════════
// BUILD LINK ROW
// ══════════════════════════════════════════════════════════════════════

// First character of the name, shown on the card's letter tile.
// Derived every time it is drawn and never stored. Unnamed links show "U" (Untitled).
function tileLetter(name) {
  const t = String(name ?? '').trim()
  return t ? Array.from(t)[0] : 'U'
}

// Shows the Open button as usable only for a non-empty URL with a safe scheme.
// javascript:, data: and vbscript: URLs stay plain text and can never be opened from here.
function syncOpenBtn(a, url) {
  const ok = !!url && isSafeHref(url)
  a.classList.toggle('lac-disabled', !ok)
  if (ok) { a.href = fullAddress(url); a.title = 'Open link' }
  else { a.removeAttribute('href'); a.title = url ? "Can't open this kind of link" : 'No URL to open' }
}

function closeLinkMenus() {
  document.querySelectorAll('.lk-menu.open').forEach(m => m.classList.remove('open'))
  document.querySelectorAll('.menu-open').forEach(el => el.classList.remove('menu-open'))
  document.querySelectorAll('.lac-more').forEach(b => b.setAttribute('aria-expanded', 'false'))
}

// Tick marks (Phase 10). The screen follows the click at once; if the save fails it is undone.
function paintTick(card, on) {
  card.classList.toggle('ticked', on)
  card.querySelector('.lk-tick')?.setAttribute('aria-checked', String(on))
}

async function doToggleTick(card, linkId) {
  if (isViewer || !checksReady()) return
  const on = !isTicked(linkId)
  const saving = setTicked(linkId, on)
  paintTick(card, on)
  if (!(await saving)) {
    paintTick(card, isTicked(linkId))
    showNotice('Tick not saved', 'The tick could not be saved, so it was undone. Check your connection and try again.')
  }
}

async function doToggleTracking(sheetId) {
  if (isViewer || !checksReady()) return
  const on = !trackingOn(sheetId)
  const saving = setTracking(sheetId, on)
  syncSheetChrome()
  if (!(await saving)) {
    syncSheetChrome()
    showNotice('Setting not saved', 'The tick boxes switch could not be saved, so it was undone. Check your connection and try again.')
  }
}

function buildLinkCard(sheetId, folderId, lk) {
  const card = document.createElement('div')
  card.className = 'link-card link-row'   // .link-row is kept: handlers and search find cards by it
  card.dataset.lid = lk.id
  card.draggable = false

  const top = document.createElement('div')
  top.className = 'lk-top'

  const tile = document.createElement('i')
  tile.className = 'lk-tile'; tile.textContent = tileLetter(lk.name)

  const nmCell = Object.assign(document.createElement('div'), { className: 'link-cell' })
  nmCell.dataset.field = 'name'; renderCellDisplay(nmCell, 'name', lk.name)

  const urlCell = Object.assign(document.createElement('div'), { className: 'link-cell' })
  urlCell.dataset.field = 'url'; renderCellDisplay(urlCell, 'url', lk.url)

  const descCell = Object.assign(document.createElement('div'), { className: 'link-cell' })
  descCell.dataset.field = 'description'; renderCellDisplay(descCell, 'description', lk.description)

  const actions = document.createElement('div')
  actions.className = 'link-actions'

  // Copy (also available to visitors). Reads live state on click, not a stale copy.
  const copyBtn = document.createElement('button')
  copyBtn.className = 'lac lac-copy' + (lk.url ? '' : ' lac-disabled')
  copyBtn.title = lk.url ? 'Copy URL' : 'No URL to copy'
  copyBtn.innerHTML = SVG_COPY
  copyBtn.addEventListener('click', e => {
    e.stopPropagation()
    const sh2 = state.sheets.find(s => s.id === sheetId)
    const fo2 = sh2?.folders.find(f => f.id === folderId)
    const lk2 = fo2?.links.find(l => l.id === lk.id)
    if (!lk2?.url) return
    copyToClipboard(lk2.url, copyBtn)
  })

  // Open in a new tab (also available to visitors)
  const openBtn = document.createElement('a')
  openBtn.className = 'lac lac-open'; openBtn.target = '_blank'; openBtn.rel = 'noopener noreferrer'
  openBtn.innerHTML = SVG_OPEN
  syncOpenBtn(openBtn, lk.url)
  openBtn.addEventListener('click', e => e.stopPropagation())

  actions.append(openBtn)
  if (isViewer) actions.append(copyBtn)

  if (!isViewer) {
    // "More" menu: Copy and Delete
    const menu = document.createElement('div')
    menu.className = 'lk-menu'
    menu.addEventListener('click', e => e.stopPropagation())

    copyBtn.className = 'lk-item lac-copy' + (lk.url ? '' : ' lac-disabled')
    copyBtn.innerHTML = SVG_COPY + '<span>Copy link</span>'

    const delBtn = document.createElement('button')
    delBtn.className = 'lk-item lk-danger'
    delBtn.innerHTML = SVG_TRASH + '<span>Delete</span>'
    delBtn.addEventListener('click', () => { closeLinkMenus(); doDeleteLink(sheetId, folderId, lk.id) })
    const moveBtn = document.createElement('button')
    moveBtn.className = 'lk-item'
    moveBtn.innerHTML = '<span>→</span><span>Move to other Sheet</span>'
    moveBtn.addEventListener('click', () => { closeLinkMenus(); openMoveDialog(lk.id) })
    menu.append(copyBtn, moveBtn, delBtn)
    card.appendChild(menu)

    const moreBtn = document.createElement('button')
    moreBtn.className = 'lac lac-more'; moreBtn.title = 'More options'; moreBtn.textContent = '⋯'
    moreBtn.setAttribute('aria-expanded', 'false')
    moreBtn.addEventListener('click', e => {
      e.stopPropagation()
      const open = !menu.classList.contains('open')
      closeLinkMenus()
      if (!open) return
      menu.classList.add('open')
      moreBtn.setAttribute('aria-expanded', 'true')
      card.classList.add('menu-open')
      card.closest('.folder-card')?.classList.add('menu-open')
    })
    const dh = document.createElement('span')
    dh.className = 'lac lac-drag'; dh.innerHTML = SVG_DOTS; dh.title = 'Drag to reorder'
    enableTouchDrag(dh, card, lk.id, folderId)
    // Pick up by the Drag button or any part that is not text or a button
    card.addEventListener('mousedown', e => {
      card.draggable = !card.querySelector('input, textarea') &&
        !e.target.closest('.lc-inner, .lac:not(.lac-drag), .lk-menu, .lk-tick')
    })
    card.addEventListener('mouseup', () => { card.draggable = false })

    actions.append(moreBtn, dh)

    // Click any of the three fields to edit it in place
    ;[nmCell, urlCell, descCell].forEach(cell => {
      cell.addEventListener('click', () => startCellEdit(cell, sheetId, folderId, lk.id, cell.dataset.field))
    })

    card.addEventListener('dragstart', e => { if (card.draggable) onLinkDragStart(e, folderId, lk.id) })
    card.addEventListener('dragover', e => onLinkDragOver(e, card, folderId))
    card.addEventListener('drop', e => onLinkDrop(e, sheetId, folderId, lk.id))
    card.addEventListener('dragend', onLinkDragEnd)
  }

  top.append(tile, nmCell, actions)
  card.append(top, urlCell, descCell)

  // Tick box, bottom right (owner only, and only on sheets where the switch is on).
  // It is a button, not a form field: cards treat any form field inside them as "being edited".
  if (!isViewer && checksReady()) {
    const tick = document.createElement('button')
    tick.className = 'lk-tick'; tick.type = 'button'
    tick.setAttribute('role', 'checkbox'); tick.setAttribute('aria-label', 'Mark as done')
    tick.title = 'Mark as done'
    tick.innerHTML = `<span class="lk-box">${SVG_CHECK}</span>`
    tick.addEventListener('click', e => { e.stopPropagation(); doToggleTick(card, lk.id) })
    card.appendChild(tick)
    paintTick(card, isTicked(lk.id))
  }
  return card
}


// ══════════════════════════════════════════════════════════════════════
// SEARCH
// ══════════════════════════════════════════════════════════════════════

function performSearch(query) {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const results = []
  state.sheets.forEach(sheet => {
    sheet.folders.forEach(folder => {
      folder.links.forEach(link => {
        const hit = (link.name?.toLowerCase().includes(q)) ||
          (link.url?.toLowerCase().includes(q)) ||
          (link.description?.toLowerCase().includes(q))
        if (hit) results.push({ sheetId: sheet.id, sheetName: sheet.name, folderId: folder.id, folderName: isUnsorted(folder) ? UNSORTED_LABEL : folder.name, linkId: link.id, linkName: link.name, linkUrl: link.url })
      })
    })
  })
  return results
}

function showSearchDropdown(results, query) {
  const dd = document.getElementById('search-dropdown')
  dd.innerHTML = ''
  if (!results.length) {
    const empty = document.createElement('div')
    empty.className = 'search-empty'
    empty.textContent = `No results for "${query}"`
    dd.appendChild(empty)
  } else {
    results.forEach(r => {
      const item = document.createElement('div')
      item.className = 'search-result'
      item.setAttribute('role', 'option')
      const display = r.linkName || r.linkUrl
      const nameEl = document.createElement('div')
      nameEl.className = 'sr-name' + (display ? '' : ' sr-unnamed')
      nameEl.textContent = display || '(unnamed link)'
      const metaEl = document.createElement('div')
      metaEl.className = 'sr-meta'
      metaEl.textContent = `${r.sheetName} / ${r.folderName}`
      item.append(nameEl, metaEl)
      item.addEventListener('click', () => { closeSearch(); navigateToResult(r) })
      dd.appendChild(item)
    })
  }
  dd.classList.add('open')
}

function closeSearch() {
  const inp = document.getElementById('search-input')
  const dd = document.getElementById('search-dropdown')
  if (inp) inp.value = ''
  if (dd) dd.classList.remove('open')
}

function collapseDropdown() {
  document.getElementById('search-dropdown')?.classList.remove('open')
}

function navigateToResult(result) {
  if (state.settings.activeSheetId !== result.sheetId) {
    setActiveSheet(result.sheetId)
  }
  const sh = state.sheets.find(s => s.id === result.sheetId)
  const fo = sh?.folders.find(f => f.id === result.folderId)
  if (fo?.collapsed) { fo.collapsed = false; updateFolderCollapsed(fo.id, false) }
  renderAll()
  setTimeout(() => {
    const row = document.querySelector(`.link-row[data-lid="${result.linkId}"]`)
    if (!row) return
    row.scrollIntoView({ behavior: 'smooth', block: 'center' })
    row.classList.remove('search-highlight')
    void row.offsetWidth
    row.classList.add('search-highlight')
    row.addEventListener('animationend', () => row.classList.remove('search-highlight'), { once: true })
  }, 20)
}


// ══════════════════════════════════════════════════════════════════════
// RENDER — MAIN AREA
// ══════════════════════════════════════════════════════════════════════

function sheetCounts(sheet) {
  const links = sheet.folders.reduce((n, fo) => n + fo.links.length, 0)
  return `${plural(realFolders(sheet).length, 'folder')} · ${plural(links, 'link')}`
}

// Refreshes the heading and control panel from state. renderTabs() calls this, and most
// handlers already call renderTabs() after an edit, so the date and counts stay current.
function syncSheetChrome() {
  const sh = activeSheet()
  if (!sh) return
  const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text }
  set('cp-vis', sh.is_public ? 'Public' : 'Private')
  const visSw = document.getElementById('cp-vis-sw')
  if (visSw) {
    visSw.setAttribute('aria-checked', String(!!sh.is_public))
    visSw.querySelector('.tool-switch')?.classList.toggle('on', !!sh.is_public)
  }
  const ticking = !isViewer && checksReady() && trackingOn(sh.id)
  set('cp-tick', ticking ? 'On' : 'Off')
  const tickSw = document.getElementById('cp-tick-sw')
  if (tickSw) {
    tickSw.setAttribute('aria-checked', String(ticking))
    tickSw.querySelector('.tool-switch')?.classList.toggle('on', ticking)
  }
  document.getElementById('main-area')?.classList.toggle('tracking', ticking)
  set('cp-edited', fmtDate(sh.last_edit_date))
  set('cp-contents', sheetCounts(sh))
  const title = document.querySelector('.sheet-title')
  if (title) title.textContent = sh.name
  sh.folders.forEach(fo => {
    const chip = document.querySelector(`.chip[data-fid="${fo.id}"]`)
    if (chip && chip.textContent !== fo.name) chip.textContent = fo.name
  })
}

// Phones: the sidebar is hidden, so sheets become a row of chips (CSS shows it on narrow windows only).
function buildSheetChips() {
  const row = document.createElement('div')
  row.className = 'sheet-chips'
  orderedSheets().forEach(sh => {
    const chip = document.createElement('button')
    chip.className = 'chip' + (sh.id === state.settings.activeSheetId ? ' current' : '')
    chip.textContent = sh.name
    chip.addEventListener('click', () => { if (sh.id !== state.settings.activeSheetId) activateSheet(sh.id) })
    row.appendChild(chip)
  })
  if (!isViewer) {
    const add = document.createElement('button')
    add.className = 'chip chip-add'; add.title = 'New sheet'; add.textContent = '+'
    add.addEventListener('click', startCreate)
    row.appendChild(add)
  }
  return row
}

// Phones: rename the sheet from a pencil next to its title (desktop uses the sidebar pencil).
function startTitleRename(sheet, h1) {
  if (h1.querySelector('input')) return
  const inp = Object.assign(document.createElement('input'), {
    type: 'text', className: 'title-rename-input', value: sheet.name, maxLength: 48
  })
  h1.textContent = ''; h1.appendChild(inp); inp.focus(); inp.select()
  let done = false
  const commit = () => { if (done) return; done = true; doRenameSheet(sheet.id, inp.value.trim() || sheet.name) }
  const cancel = () => { if (done) return; done = true; h1.textContent = sheet.name }
  inp.addEventListener('blur', commit)
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); commit() }
    if (e.key === 'Escape') { e.preventDefault(); cancel() }
  })
}

function buildSheetHead(sheet) {
  const head = document.createElement('div')
  head.className = 'sheet-head'

  const left = document.createElement('div')
  const eyebrow = document.createElement('div')
  eyebrow.className = 'sheet-eyebrow'; eyebrow.textContent = isViewer ? 'SHEET' : 'YOUR SHEET'
  const h1 = document.createElement('h1')
  h1.className = 'sheet-title'; h1.textContent = sheet.name
  if (isViewer) {
    left.append(eyebrow, h1)
  } else {
    const titleRow = document.createElement('div')
    titleRow.className = 'sheet-title-row'
    const pencil = document.createElement('button')
    pencil.className = 'title-edit'; pencil.title = 'Rename sheet'; pencil.innerHTML = SVG_PENCIL
    pencil.addEventListener('click', () => startTitleRename(sheet, h1))
    titleRow.append(h1, pencil)
    left.append(eyebrow, titleRow)
  }

  // Control panel. The owner can change visibility and delete the sheet here;
  // visitors get the same facts as plain text, with no controls in the page at all.
  const panel = document.createElement('div')
  panel.className = 'ctrl-panel'
  const pe = document.createElement('div')
  pe.className = 'sheet-eyebrow'; pe.textContent = isViewer ? 'SHEET DETAILS' : 'SHEET CONTROLS'
  panel.appendChild(pe)

  const row = (label, content) => {
    const r = document.createElement('div')
    r.className = 'cp-row'
    const l = document.createElement('span'); l.textContent = label
    r.append(l, content)
    panel.appendChild(r)
  }
  const value = id => { const b = document.createElement('b'); b.id = id; return b }

  if (isViewer) {
    row('Visibility', value('cp-vis'))
  } else {
    const sw = document.createElement('button')
    sw.className = 'sw-btn'; sw.id = 'cp-vis-sw'; sw.setAttribute('role', 'switch')
    sw.title = 'Public sheets can be seen by visitors. Click to change.'
    const knob = document.createElement('i'); knob.className = 'tool-switch'
    sw.append(value('cp-vis'), knob)
    sw.addEventListener('click', () => doToggleSheetPublic(sheet.id))
    row('Visibility', sw)
  }
  if (!isViewer && checksReady()) {
    const tsw = document.createElement('button')
    tsw.className = 'sw-btn'; tsw.id = 'cp-tick-sw'; tsw.setAttribute('role', 'switch')
    tsw.title = 'Show a tick box on every card of this sheet. Only you can see it.'
    const tknob = document.createElement('i'); tknob.className = 'tool-switch'
    tsw.append(value('cp-tick'), tknob)
    tsw.addEventListener('click', () => doToggleTracking(sheet.id))
    row('Tick boxes', tsw)
  }
  row('Last edited', value('cp-edited'))
  row('Contents', value('cp-contents'))

  if (!isViewer) {
    const del = document.createElement('button')
    del.className = 'cp-danger'; del.id = 'cp-delete'; del.textContent = 'Delete sheet'
    del.addEventListener('click', () => doDeleteSheet(sheet.id))
    row('Danger zone', del)
  }

  head.append(left, panel)
  return head
}

function scrollBehavior() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

// Highlights the chip and sidebar row of the folder currently in view.
function setCurrentFolder(fid) {
  currentFolderId = fid
  document.querySelectorAll('.chip-row .chip, .sb-folder').forEach(el => el.classList.toggle('current', el.dataset.fid === fid))
}

// Watches the folder sections and marks the topmost one in view as current.
function watchCurrentFolder() {
  if (_folderObserver) { _folderObserver.disconnect(); _folderObserver = null }
  const area = document.getElementById('main-area')
  const cards = [...area.querySelectorAll('.folder-card')]
  if (!cards.length) return
  if (!cards.some(c => c.dataset.fid === currentFolderId)) setCurrentFolder(cards[0].dataset.fid)
  else setCurrentFolder(currentFolderId)
  if (typeof IntersectionObserver === 'undefined') return
  const visible = new Set()
  _folderObserver = new IntersectionObserver(entries => {
    entries.forEach(en => { if (en.isIntersecting) visible.add(en.target); else visible.delete(en.target) })
    const first = cards.find(c => visible.has(c))
    if (first) setCurrentFolder(first.dataset.fid)
  }, { root: area, rootMargin: (matchMedia('(max-width: 820px)').matches ? '-120px' : '-70px') + ' 0px -55% 0px' })
  cards.forEach(c => _folderObserver.observe(c))
}

// Chips and sidebar folders: scroll to the folder and open it if it is collapsed.
// (Opening a collapsed folder saves its "collapsed" flag, exactly as search does today.)
function jumpToFolder(folderId) {
  const sh = activeSheet()
  const fo = sh?.folders.find(f => f.id === folderId)
  const card = document.querySelector(`.folder-card[data-fid="${folderId}"]`)
  if (!sh || !fo || !card) return
  if (fo.collapsed) doToggleFolder(sh.id, fo.id)
  setCurrentFolder(folderId)
  card.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })
  const hdr = card.querySelector('.folder-header')
  hdr.classList.remove('jump-pulse'); void hdr.offsetWidth; hdr.classList.add('jump-pulse')
  hdr.addEventListener('animationend', () => hdr.classList.remove('jump-pulse'), { once: true })
}

function buildChipRow(sheet) {
  const row = document.createElement('div')
  row.className = 'chip-row'
  ;realFolders(sheet).sort((a, b) => a.order - b.order).forEach(fo => {
    const chip = document.createElement('button')
    chip.className = 'chip'; chip.dataset.fid = fo.id; chip.textContent = fo.name
    chip.addEventListener('click', () => jumpToFolder(fo.id))
    row.appendChild(chip)
  })
  return row
}

function linkDropZone(el, sheetId, folderId) {
  el.dataset.dropSheet = sheetId; el.dataset.dropFolder = folderId
  el.addEventListener('dragover', e => {
    if (!linkDragId) return
    e.preventDefault()
    document.querySelectorAll('.link-drag-over').forEach(r => r.classList.remove('link-drag-over'))
    el.classList.add('link-drop-zone')
  })
  el.addEventListener('dragleave', () => el.classList.remove('link-drop-zone'))
  el.addEventListener('drop', e => {
    el.classList.remove('link-drop-zone')
    if (linkDragId) onLinkDrop(e, sheetId, folderId, null)
  })
}

async function doMoveLink(linkId, toSheetId, toFolderId, beforeId = null) {
  if (isViewer) return
  let srcSh, srcFo, lk
  state.sheets.forEach(s => s.folders.forEach(f => {
    const hit = f.links.find(l => l.id === linkId)
    if (hit) { srcSh = s; srcFo = f; lk = hit }
  }))
  const sh = state.sheets.find(s => s.id === toSheetId)
  const fo = sh?.folders.find(f => f.id === toFolderId)
  if (!lk || !fo || fo === srcFo) return

  const run = async () => {
    const byOrder = (a, b) => a.order - b.order
    const oldSrc = srcFo.links, oldDst = fo.links
    const src = oldSrc.filter(l => l !== lk).sort(byOrder)
    const dst = [...oldDst].sort(byOrder)
    const at = dst.findIndex(l => l.id === beforeId)
    dst.splice(at < 0 ? dst.length : at, 0, lk)
    const was = new Map([...src, ...dst].map(l => [l.id, l.order]))
    srcFo.links = src; fo.links = dst; lk.folder_id = fo.id
    src.forEach((l, i) => { l.order = i }); dst.forEach((l, i) => { l.order = i })
    renderMain(); renderTabs()

    const { error } = await moveLink(lk.id, fo.id, lk.order)
    if (error) {
      srcFo.links = oldSrc; fo.links = oldDst; lk.folder_id = srcFo.id
      ;[...oldSrc, ...oldDst].forEach(l => { l.order = was.get(l.id) ?? l.order })
      renderMain(); renderTabs()
      showConfirm('Move failed', 'The link was put back. Check your connection and try again.', () => {}, { okLabel: 'OK' })
      return
    }
    ;[...src, ...dst].forEach(l => { if (l !== lk && was.get(l.id) !== l.order) updateLinkOrder(l.id, l.order) })
    srcSh.last_edit_date = sh.last_edit_date = isoToday()
    touchSheet(srcSh.id)
    if (sh !== srcSh) touchSheet(sh.id)
    renderTabs()
  }

  if (sh.is_public && !srcSh.is_public) {
    showConfirm('Move into a public sheet?', 'Visitors will be able to see this link.', run, { okLabel: 'Move' })
  } else run()
}

// A card moved to another sheet waits in that sheet's "Unsorted links" box
async function moveToSheet(linkId, sheetId) {
  if (isViewer) return
  const sh = state.sheets.find(s => s.id === sheetId)
  if (!sh) return
  let box = sh.folders.find(isUnsorted)
  if (!box) {
    const order = sh.folders.reduce((m, f) => Math.max(m, f.order), -1) + 1
    const { data, error } = await createFolder(sh.id, UNSORTED, order)
    if (error || !data) {
      showConfirm('Move failed', 'The link was not moved. Check your connection and try again.', () => {}, { okLabel: 'OK' })
      return
    }
    data.links = []
    sh.folders.push(data)
    box = data
  }
  doMoveLink(linkId, sh.id, box.id)
}

function openMoveDialog(linkId) {
  const el = document.createElement('div')
  el.className = 'dlg-overlay'; el.tabIndex = -1
  el.innerHTML = `<div class="dlg-box" role="dialog" aria-modal="true">
    <div class="dlg-title">Move to other Sheet</div><div class="move-list"></div>
    <div class="dlg-actions"><button class="btn btn-ghost">Cancel</button></div></div>`
  const list = el.querySelector('.move-list')
  const others = state.sheets
    .filter(sh => !sh.folders.some(f => f.links.some(l => l.id === linkId)))
    .sort((a, b) => a.order - b.order)
  others.forEach(sh => {
    const b = document.createElement('button')
    b.className = 'lk-item'
    b.textContent = sh.name + (sh.is_public ? ' (public)' : '')
    b.addEventListener('click', () => { el.remove(); moveToSheet(linkId, sh.id) })
    list.appendChild(b)
  })
  if (!others.length) list.textContent = 'You have no other sheet yet.'
  el.querySelector('.btn').onclick = () => el.remove()
  el.addEventListener('click', e => { if (e.target === el) el.remove() })
  el.addEventListener('keydown', e => { if (e.key === 'Escape') el.remove() })
  document.body.appendChild(el)
  el.focus()
}

function buildFolderSection(sheet, fo) {
  const links = [...fo.links].sort((a, b) => a.order - b.order)

  const card = document.createElement('section')
  const uns = isUnsorted(fo)
  card.className = 'folder-card' + (uns ? ' unsorted' : fo.collapsed ? ' collapsed' : '')
  card.dataset.fid = fo.id

  const hdr = document.createElement('div')
  hdr.className = 'folder-header'

  const chevron = document.createElement('span')
  chevron.className = 'folder-chevron'; chevron.innerHTML = SVG_CHEVRON

  const nmEl = document.createElement('span')
  nmEl.className = 'folder-name'; nmEl.textContent = uns ? UNSORTED_LABEL : fo.name

  const badge = document.createElement('span')
  badge.className = 'folder-badge'; badge.textContent = plural(links.length, 'link').toUpperCase()

  const rule = document.createElement('span')
  rule.className = 'folder-rule'

  hdr.append(chevron, nmEl, badge, rule)

  if (!isViewer && !uns) {
    const delBtn = document.createElement('button')
    delBtn.className = 'folder-del'; delBtn.title = 'Delete folder'; delBtn.innerHTML = SVG_TRASH
    delBtn.addEventListener('click', e => { e.stopPropagation(); doDeleteFolder(sheet.id, fo.id) })
    hdr.appendChild(delBtn)
    linkDropZone(hdr, sheet.id, fo.id)
    nmEl.addEventListener('dblclick', e => { e.stopPropagation(); startFolderRename(card, sheet.id, fo.id, nmEl) })
  }

  hdr.addEventListener('click', e => {
    if (uns || e.target.closest('.folder-del') || e.target.closest('.folder-rename-inp')) return
    doToggleFolder(sheet.id, fo.id)
  })

  const body = document.createElement('div')
  body.className = 'folder-body'

  if (links.length > 0 || !isViewer) {
    const grid = document.createElement('div')
    grid.className = 'link-grid'
    links.forEach((lk, i) => {
      const c = buildLinkCard(sheet.id, fo.id, lk)
      c.style.setProperty('--i', Math.min(i, 8))
      grid.appendChild(c)
    })
    if (!isViewer && !uns) {
      const add = document.createElement('button')
      add.className = 'add-card'; add.textContent = '+ Add link'
      add.addEventListener('click', () => addLink(sheet.id, fo.id))
      grid.appendChild(add)
      linkDropZone(add, sheet.id, fo.id)
    }
    body.appendChild(grid)
  } else {
    const empty = document.createElement('div')
    empty.className = 'folder-empty'
    empty.textContent = 'No links in this folder.'
    body.appendChild(empty)
  }

  if (!uns) body.prepend(notepad('folder', fo.id))

  card.append(hdr, body)
  return card
}

function renderMain() {
  const area = document.getElementById('main-area')

  if (_switchingSheet) {
    area.classList.remove('sheet-switch')
    void area.offsetWidth
    area.classList.add('sheet-switch')
  }

  const sheet = activeSheet()

  if (!sheet) {
    area.innerHTML = `<div class="empty-state"><span>No sheets found.</span></div>`
    _firstPaint = false
    return
  }

  area.innerHTML = ''
  area.classList.toggle('animate-in', _switchingSheet || _firstPaint)
  area.appendChild(buildSheetChips())
  area.appendChild(buildSheetHead(sheet))
  area.appendChild(notepad('sheet', sheet.id))

  const boxes = sheet.folders.filter(f => isUnsorted(f) && f.links.length)
  if (!boxes.length && !realFolders(sheet).length) {
    const adminHint = isViewer ? '' : ' click <strong>+ Add Folder</strong> to get started'
    const empty = document.createElement('div')
    empty.className = 'empty-state in-sheet'
    empty.innerHTML = `
      <svg width="54" height="54" viewBox="0 0 54 54" fill="none" color="var(--muted)" aria-hidden="true">
        <path d="M7 44V20a2 2 0 0 1 2-2h13l4.5 4.5H47a2 2 0 0 1 2 2v19.5a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2Z"
              stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/>
        <path d="M27 30.5v9M22.5 35h9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      </svg>
      <span>No folders yet${adminHint}</span>`
    area.appendChild(empty)
    syncSheetChrome()
    _firstPaint = false
    return
  }

  area.appendChild(buildChipRow(sheet))

  const list = document.createElement('div')
  list.id = 'folder-list'
  ;[...boxes, ...realFolders(sheet).sort((a, b) => a.order - b.order)].forEach(fo => list.appendChild(buildFolderSection(sheet, fo)))
  area.appendChild(list)
  syncSheetChrome()
  watchCurrentFolder()
  _firstPaint = false
}


// ══════════════════════════════════════════════════════════════════════
// RENDER — TAB BAR
// ══════════════════════════════════════════════════════════════════════

// Sidebar footer: owner sees Export, Import, theme and Log out; visitors see theme and Login.
// These reuse the same handlers as the top-bar buttons (which return on phones).
function buildSidebarTools() {
  const box = document.createElement('div')
  box.className = 'sb-tools'

  const tool = (label, icon, title, onClick) => {
    const b = document.createElement('button')
    b.className = 'sb-tool'; b.title = title
    const l = document.createElement('span'); l.textContent = label
    const i = document.createElement('span'); i.className = 'sb-tool-ico'; i.innerHTML = icon
    b.append(l, i)
    b.addEventListener('click', onClick)
    box.appendChild(b)
    return b
  }

  const theme = document.createElement('button')
  theme.className = 'sb-tool sb-theme'; theme.setAttribute('role', 'switch'); theme.title = 'Switch between dark and light theme'
  const tl = document.createElement('span'); tl.textContent = 'Light theme'
  const tsw = document.createElement('i'); tsw.className = 'tool-switch theme-switch'
  theme.append(tl, tsw)
  theme.addEventListener('click', toggleTheme)
  box.appendChild(theme)

  if (!isViewer) tool('Log out', SVG_LOGOUT, 'Logout', async () => { await logout() })
  else tool('Login', SVG_LOGIN, 'Admin Login', showAuthModal)

  return box
}

function renderTabs() {
  const bar = document.getElementById('tab-bar')
  bar.innerHTML = ''

  const sheetsLabel = document.createElement('div')
  sheetsLabel.className = 'sb-label sb-head'
  const labelText = document.createElement('span'); labelText.textContent = 'SHEETS'
  const fold = document.createElement('button')
  fold.className = 'sb-collapse' + (sheetsCollapsed ? ' collapsed' : '')
  fold.title = sheetsCollapsed ? 'Show all sheets' : 'Show only the open sheet'
  fold.innerHTML = SVG_CHEVRON
  fold.addEventListener('click', () => {
    sheetsCollapsed = !sheetsCollapsed
    localStorage.setItem('urlmgr_sheets_collapsed', sheetsCollapsed ? '1' : '0')
    renderTabs()
  })
  sheetsLabel.append(labelText, fold)
  bar.appendChild(sheetsLabel)

  orderedSheets().forEach(sheet => {
    if (sheetsCollapsed && sheet.id !== state.settings.activeSheetId) return
    const tab = document.createElement('div')
    tab.className = 'sheet-tab' + (sheet.id === state.settings.activeSheetId ? ' active' : '')
    tab.dataset.id = sheet.id
    tab.draggable = !isViewer
    if (!isViewer) tab.classList.add('editable')

    const nm = document.createElement('span')
    nm.className = 'tab-name'; nm.textContent = sheet.name

    const dt = document.createElement('span')
    dt.className = 'tab-date'; dt.textContent = 'Edited ' + fmtDate(sheet.last_edit_date)

    const text = document.createElement('span')
    text.className = 'tab-text'
    text.append(nm, dt)
    tab.appendChild(text)

    if (!isViewer) {
      // Public/private toggle icon
      const pub = document.createElement('span')
      pub.className = 'tab-pub'
      pub.innerHTML = sheet.is_public ? SVG_GLOBE : SVG_LOCK
      pub.title = sheet.is_public ? 'Public — click to make private' : 'Private — click to make public'
      pub.addEventListener('click', e => { e.stopPropagation(); doToggleSheetPublic(sheet.id) })

      // Delete ✕
      const del = document.createElement('span')
      del.className = 'tab-del'; del.title = 'Delete sheet'; del.textContent = '✕'
      del.addEventListener('click', e => { e.stopPropagation(); doDeleteSheet(sheet.id) })

      // Rename ✎ — a visible button, so renaming isn't hidden behind a double-click
      const edit = document.createElement('span')
      edit.className = 'tab-edit'; edit.title = 'Rename sheet'; edit.innerHTML = SVG_PENCIL
      edit.addEventListener('click', e => { e.stopPropagation(); startRename(tab, sheet, nm) })

      const tools = document.createElement('span')
      tools.className = 'tab-tools'
      tools.append(edit, pub, del)
      tab.appendChild(tools)

      // Double-clicking the name still works as a shortcut
      tab.addEventListener('dblclick', e => {
        if (e.target.closest('.tab-del, .tab-pub, .tab-edit')) return
        startRename(tab, sheet, nm)
      })
      tab.addEventListener('dragstart', onDragStart)
      tab.addEventListener('dragover', onDragOver)
      tab.addEventListener('drop', onDrop)
      tab.addEventListener('dragend', onDragEnd)
    }

    tab.addEventListener('click', e => {
      if (e.target.classList.contains('tab-del') || e.target.classList.contains('tab-pub')) return
      if (tab.querySelector('.tab-rename-input')) return
      // Clicking the sheet that is already open does nothing. Redrawing the list on that click
      // replaced the tab under the mouse, so the second click of a double-click never reached it.
      if (sheet.id === state.settings.activeSheetId) return
      activateSheet(sheet.id)
    })

    bar.appendChild(tab)
  })

  if (!isViewer && !sheetsCollapsed) {
    const plus = document.createElement('div')
    plus.id = 'tab-add'; plus.title = 'New sheet'; plus.textContent = '+ New sheet'
    plus.addEventListener('click', startCreate)
    bar.appendChild(plus)
  }

  // Folders of the active sheet: click to jump, drag to reorder (owner)
  const sh = activeSheet()
  if (sh) {
    const foldersLabel = document.createElement('div')
    foldersLabel.className = 'sb-label'; foldersLabel.textContent = 'FOLDERS'
    bar.appendChild(foldersLabel)

    const folders = realFolders(sh).sort((a, b) => a.order - b.order)
    if (!folders.length) {
      const none = document.createElement('div')
      none.className = 'sb-empty'; none.textContent = 'No folders yet'
      bar.appendChild(none)
    }
    folders.forEach(fo => {
      const row = document.createElement('div')
      row.className = 'sb-folder' + (fo.id === currentFolderId ? ' current' : '')
      row.dataset.fid = fo.id
      row.addEventListener('click', () => jumpToFolder(fo.id))
      if (!isViewer) {
        row.draggable = true
        row.addEventListener('dragstart', e => onFolderDragStart(e, sh.id, fo.id))
        row.addEventListener('dragover', e => onFolderDragOver(e, row))
        row.addEventListener('drop', e => onFolderDrop(e, sh.id, fo.id))
        row.addEventListener('dragend', onFolderDragEnd)
      }

      const ico = document.createElement('span')
      ico.className = 'sb-folder-ico'; ico.innerHTML = isViewer ? SVG_FOLDER : SVG_DOTS

      const name = document.createElement('span')
      name.className = 'sb-folder-name'; name.textContent = fo.name

      const count = document.createElement('em')
      count.className = 'sb-folder-count'; count.textContent = fo.links.length

      row.append(ico, name, count)
      if (!isViewer) row.addEventListener('dblclick', () => startSidebarFolderRename(row, sh, fo, name))
      bar.appendChild(row)
    })
  }

  bar.appendChild(buildSidebarTools())
  syncThemeSwitches()
  syncSheetChrome()
}

// Double-click a folder in the sidebar to rename it. Empty or unchanged names are not saved.
function startSidebarFolderRename(row, sheet, fo, nameEl) {
  if (row.querySelector('input')) return
  const inp = Object.assign(document.createElement('input'), {
    type: 'text', className: 'tab-rename-input', value: fo.name
  })
  row.draggable = false
  nameEl.replaceWith(inp); inp.focus(); inp.select()
  inp.addEventListener('click', e => e.stopPropagation())
  inp.addEventListener('dblclick', e => e.stopPropagation())
  let done = false
  const finish = async save => {
    if (done) return; done = true
    const v = inp.value.trim()
    if (save && v && v !== fo.name) await doRenameFolder(sheet.id, fo.id, v)
    renderTabs()
    const heading = document.querySelector(`.folder-card[data-fid="${fo.id}"] .folder-name`)
    if (heading) heading.textContent = fo.name
  }
  inp.addEventListener('blur', () => finish(true))
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true) }
    if (e.key === 'Escape') { e.preventDefault(); finish(false) }
  })
}

function startRename(tab, sheet, nm) {
  if (tab.querySelector('.tab-rename-input')) return
  const inp = Object.assign(document.createElement('input'), {
    type: 'text', className: 'tab-rename-input', value: sheet.name, maxLength: 48
  })
  // A draggable parent makes mouse text-selection inside the input unreliable
  tab.draggable = false
  nm.replaceWith(inp); inp.focus(); inp.select()
  let done = false
  const commit = () => { if (done) return; done = true; doRenameSheet(sheet.id, inp.value.trim() || sheet.name) }
  const cancel = () => { if (done) return; done = true; renderTabs() }
  inp.addEventListener('blur', commit)
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); commit() }
    if (e.key === 'Escape') { e.preventDefault(); cancel() }
  })
}

function startCreate(e) {
  // Called from the sidebar "+ New sheet" or from the phone "+" chip: the input appears just before it
  const plus = (e && e.currentTarget && e.currentTarget.isConnected) ? e.currentTarget : document.getElementById('tab-add')
  const bar = plus.parentNode
  if (bar.querySelector('.tab-create-input')) return
  const inp = Object.assign(document.createElement('input'), {
    type: 'text', className: 'tab-create-input', placeholder: 'Sheet name…', maxLength: 48
  })
  bar.insertBefore(inp, plus); inp.focus()
  let done = false
  const commit = () => {
    if (done) return; done = true
    const v = inp.value.trim()
    if (v) addSheet(v); else { inp.remove(); renderTabs() }
  }
  const cancel = () => { if (done) return; done = true; inp.remove(); renderTabs() }
  inp.addEventListener('blur', commit)
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); commit() }
    if (e.key === 'Escape') { e.preventDefault(); cancel() }
  })
}


// ══════════════════════════════════════════════════════════════════════
// RENDER ALL
// ══════════════════════════════════════════════════════════════════════

function renderAll() {
  renderTabs()
  renderMain()
  syncViewerBanner()
  // Add Folder button: hidden in viewer mode
  document.getElementById('folder-add-bar').style.display = isViewer ? 'none' : ''
}


// ══════════════════════════════════════════════════════════════════════
// INIT
// ══════════════════════════════════════════════════════════════════════

// Splash screen: shown only while data loads. Never shorter than about 400 ms so it does not
// flash, always removed afterwards, and it stores nothing in the browser.
function hideSplash(startedAt) {
  const el = document.getElementById('splash')
  if (!el) return
  const wait = Math.max(0, 400 - (performance.now() - startedAt))
  setTimeout(() => {
    el.classList.add('hide')
    setTimeout(() => el.remove(), 300)
  }, wait)
}

async function init() {
  const startedAt = performance.now()
  try {
    // 1. Apply saved theme before first render to avoid flash
    if (state.settings.theme === 'light') document.body.classList.add('light')

    // 2. Show loading state while we check auth + fetch data
    document.getElementById('main-area').innerHTML = `<div class="loading-state">Loading…</div>`

    // 3. Check auth
    const session = await getSession()
    currentUser = session?.user ?? null
    isViewer = !currentUser

    // 4. Load data from Supabase
    await loadData()

    // 5. Build top-bar buttons and render everything
    initTopActions()
    renderAll()
  } finally {
    hideSplash(startedAt)
  }

  // 6. Wire Add Folder button
  document.getElementById('btn-add-folder').addEventListener('click', addFolder)
  const addBar = document.getElementById('folder-add-bar')
  const barBtn = (label, collapsed) => {
    const b = document.createElement('button')
    b.className = 'bar-btn'; b.textContent = label
    b.addEventListener('click', () => setAllFolders(collapsed))
    return b
  }
  addBar.prepend(barBtn('Expand all', false))
  addBar.append(barBtn('Collapse all', true))

  // 7. Wire search
  const searchInput = document.getElementById('search-input')
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer)
    const raw = searchInput.value
    if (!raw.trim()) { collapseDropdown(); return }
    searchTimer = setTimeout(() => showSearchDropdown(performSearch(raw), raw.trim()), 200)
  })
  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); closeSearch(); searchInput.blur() }
  })
  document.addEventListener('click', e => {
    if (!document.getElementById('search-wrap')?.contains(e.target)) collapseDropdown()
  })

  // Scroll the page while a card is dragged near the top or bottom
  document.addEventListener('dragover', e => {
    if (!linkDragId) return
    const main = document.getElementById('main-area')
    const r = main.getBoundingClientRect()
    if (e.clientY < r.top + 60) main.scrollBy(0, -14)
    else if (e.clientY > r.bottom - 120) main.scrollBy(0, 14)
  })

  // Close any open "More" menu on an outside click or Escape
  document.addEventListener('click', closeLinkMenus)
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeLinkMenus() })

  // 8. React to auth state changes (login / logout)
  onAuthChange(async (event, session) => {
    currentUser = session?.user ?? null
    isViewer = !currentUser

    if (event === 'SIGNED_IN') {
      closeAuthModal()
      await loadData()
      initTopActions()
      renderAll()
    }

    if (event === 'SIGNED_OUT') {
      await loadData()
      initTopActions()
      renderAll()
    }
  })
}

init()