// Export as PDF (Phase 10).
// Loaded on demand from main.js when the owner clicks "Export as PDF", so the two PDF
// libraries never slow down a normal page load. Read-only: this file never writes to
// the database. It receives a plain copy of the data, shows a picker, and builds the file.
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { fullAddress } from './links.js'

// Colours are the light-theme values of the existing tokens (white page, dark text, rust headings).
const RUST = [183, 65, 14]     // --rust
const INK = [26, 26, 26]       // light --white (text)
const DIM = [89, 89, 89]       // light --dim
const LINE = [224, 224, 224]   // light --b1
const ZEBRA = [249, 249, 249]  // light --card

// ══════════════════════════════════════════════════════════════════════
// CHARACTERS THE PDF CAN DRAW
// The built-in PDF font covers Western European text (WinAnsi). Anything else
// (emoji, Hindi, Gujarati, the rupee sign, arrows...) cannot be drawn, so the
// picker warns first and such characters print as "?".
// ══════════════════════════════════════════════════════════════════════
const WIN_ANSI_EXTRA = new Set([
  0x20AC, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152,
  0x017D, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A,
  0x0153, 0x017E, 0x0178
])
const INVISIBLE = new Set([0x200B, 0x200C, 0x200D, 0xFE0E, 0xFE0F, 0xFEFF])

const canDraw = cp =>
  cp === 10 || (cp >= 32 && cp <= 126) || (cp >= 160 && cp <= 255) || WIN_ANSI_EXTRA.has(cp)

// Returns the text the PDF can draw plus the list of characters it had to replace.
export function cleanText(value) {
  let text = ''
  const bad = []
  for (const ch of String(value ?? '')) {
    const cp = ch.codePointAt(0)
    if (INVISIBLE.has(cp) || cp === 13) continue
    if (cp === 9) { text += ' '; continue }
    if (canDraw(cp)) { text += ch; continue }
    bad.push(ch)
    text += '?'
  }
  return { text, bad }
}

const clean = v => cleanText(v).text
const safeLink = url => /^(https?:|mailto:)/i.test(String(fullAddress(url)).trim())

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = n => String(n).padStart(2, '0')
const fileDate = d => `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`
const longDate = d => `${pad(d.getDate())} ${MON[d.getMonth()]} ${d.getFullYear()}`

// ══════════════════════════════════════════════════════════════════════
// BUILD THE PDF
// sheets: [{ name, note?, folders: [{ name, note?, links: [{ name, url, description }] }] }]
// Only what the owner picked is in here. Layout: A4 landscape, white page, rust headings,
// one table per folder with exactly three columns (Name, URL, Description), owner name bottom right.
// ══════════════════════════════════════════════════════════════════════
export function buildPdf(sheets, owner, when = new Date()) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  doc.setProperties({ title: 'URL Manager export', author: owner, creator: 'URL Manager' })

  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = { left: 14, right: 14, top: 18, bottom: 20 }
  const usable = W - M.left - M.right
  const PT = 0.3528                       // millimetres per point
  let y = M.top

  const need = mm => { if (y + mm > H - M.bottom) { doc.addPage(); y = M.top } }

  // Heading in rust. "right" is small grey text on the same line (for the link count).
  const heading = (text, size, after, right) => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(size); doc.setTextColor(...RUST)
    const lines = doc.splitTextToSize(clean(text) || 'Untitled', usable - (right ? 28 : 0))
    need(lines.length * size * PT * 1.25 + after + 14)
    doc.text(lines, M.left, y + size * PT)
    if (right) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...DIM)
      doc.text(right, W - M.right, y + size * PT, { align: 'right' })
    }
    y += lines.length * size * PT * 1.25 + after
  }

  const noteBlock = (label, text) => {
    need(26)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...RUST)
    doc.text(label.toUpperCase(), M.left, y + 3)
    y += 5
    autoTable(doc, {
      startY: y,
      margin: { left: M.left, right: M.right, top: M.top, bottom: M.bottom },
      theme: 'plain',
      body: [[clean(text)]],
      styles: {
        font: 'helvetica', fontSize: 9.5, textColor: INK, cellPadding: 3.2,
        fillColor: ZEBRA, lineColor: LINE, lineWidth: 0.2, overflow: 'linebreak'
      }
    })
    y = doc.lastAutoTable.finalY + 7
  }

  const linksTable = links => {
    autoTable(doc, {
      startY: y,
      margin: { left: M.left, right: M.right, top: M.top, bottom: M.bottom },
      theme: 'grid',
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      head: [['Name', 'URL', 'Description']],
      body: links.map(l => [
        clean(l.name),
        { content: clean(l.url), url: String(l.url).trim() },
        clean(l.description)
      ]),
      styles: {
        font: 'helvetica', fontSize: 9, textColor: INK, overflow: 'linebreak',
        cellPadding: { top: 2.2, bottom: 2.2, left: 3, right: 3 },
        lineColor: LINE, lineWidth: 0.2, valign: 'top'
      },
      headStyles: { fillColor: RUST, textColor: [255, 255, 255], fontStyle: 'bold', lineColor: RUST },
      alternateRowStyles: { fillColor: ZEBRA },
      columnStyles: {
        0: { cellWidth: 62 },
        1: { cellWidth: 100, textColor: RUST },
        2: { cellWidth: usable - 162 }
      },
      // Only web and email addresses become clickable. Anything else stays plain text.
      didParseCell: d => {
        if (d.section === 'body' && d.column.index === 1 && !safeLink(d.cell.raw?.url ?? '')) d.cell.styles.textColor = INK
      },
      didDrawCell: d => {
        if (d.section === 'body' && d.column.index === 1 && safeLink(d.cell.raw?.url ?? '')) {
          doc.link(d.cell.x, d.cell.y, d.cell.width, d.cell.height, { url: fullAddress(d.cell.raw.url).trim() })
        }
      }
    })
    y = doc.lastAutoTable.finalY + 9
  }

  sheets.forEach((sheet, i) => {
    if (i > 0) { doc.addPage(); y = M.top }

    heading(sheet.name, 20, 1.5)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...DIM)
    doc.text(`Exported on ${longDate(when)}`, M.left, y + 3)
    y += 5
    doc.setDrawColor(...RUST); doc.setLineWidth(0.6)
    doc.line(M.left, y, W - M.right, y)
    y += 8

    if (sheet.note) noteBlock('Sheet notepad', sheet.note)

    sheet.folders.forEach(folder => {
      const n = folder.links.length
      if (!n && !folder.note) return
      need(34)
      heading(folder.name, 12.5, 2.5, n ? `${n} ${n === 1 ? 'link' : 'links'}` : undefined)
      if (folder.note) noteBlock('Notepad', folder.note)
      if (n) linksTable(folder.links)
    })
  })

  // Owner name, bottom right of every page
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...INK)
    doc.text(clean(owner), W - M.right, H - 9, { align: 'right' })
  }
  return doc
}

// ══════════════════════════════════════════════════════════════════════
// THE PICKER WINDOW
// data: { sheets, activeSheetId, notesReady, owner }
// Pick sheets, folders and notepads. The open sheet starts ticked.
// ══════════════════════════════════════════════════════════════════════
const CHEV = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 4.5 6 7.5 9 4.5"/></svg>'

const el = (tag, cls, text) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined) n.textContent = text
  return n
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

export function openPdfExport(data) {
  const { sheets, activeSheetId, notesReady, owner } = data
  const sel = new Set()
  const boxes = []          // { input, keys }

  const overlay = el('div', 'dlg-overlay'); overlay.tabIndex = -1
  const box = el('div', 'dlg-box pdf-box'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true')
  overlay.appendChild(box)
  document.body.appendChild(overlay)
  overlay.focus()
  const close = () => overlay.remove()
  overlay.addEventListener('click', e => { if (e.target === overlay) close() })
  overlay.addEventListener('keydown', e => { if (e.key === 'Escape') close() })

  const keysOf = s => [
    ...(s.note ? ['sn:' + s.id] : []),
    ...s.folders.flatMap(f => [...(f.links.length ? ['f:' + f.id] : []), ...(f.note ? ['fn:' + f.id] : [])])
  ]

  // The open sheet starts ticked (once, so "Back" from the warning keeps the owner's picks)
  sheets.filter(s => s.id === activeSheetId).forEach(s => keysOf(s).forEach(k => sel.add(k)))

  // ── Picker view ────────────────────────────────────────────────────
  const showPicker = () => {
    box.innerHTML = ''
    boxes.length = 0
    box.append(el('div', 'dlg-title', 'Export as PDF'))
    box.append(el('div', 'dlg-msg pdf-intro', 'Choose the sheets, folders and notepads to include. Each folder becomes a table of Name, URL and Description.'))

    if (!sheets.length) {
      box.append(el('div', 'pdf-hint', 'There is nothing to export yet.'))
      const a = el('div', 'dlg-actions'); const c = el('button', 'btn btn-ghost', 'Close'); c.onclick = close
      a.append(c); box.append(a); return
    }

    const mkCheck = (keys, label, count, cls) => {
      const row = el('label', 'pdf-chk' + (cls ? ' ' + cls : ''))
      const input = el('input'); input.type = 'checkbox'
      const name = el('span', 'pdf-name', label)
      row.append(input, name)
      if (count) row.append(el('span', 'pdf-count', count))
      boxes.push({ input, keys })
      input.addEventListener('change', () => {
        const allOn = keys.length && keys.every(k => sel.has(k))
        keys.forEach(k => (allOn ? sel.delete(k) : sel.add(k)))
        sync()
      })
      return row
    }

    // Select all
    const allKeys = []
    const top = el('div', 'pdf-top')
    const summary = el('span', 'pdf-summary')
    const list = el('div', 'pdf-list')

    sheets.forEach(s => {
      const keys = []
      const kids = el('div', 'pdf-kids')

      if (s.note) { const k = 'sn:' + s.id; keys.push(k); kids.append(mkCheck([k], 'Sheet notepad', '', 'pdf-kid')) }
      s.folders.forEach(f => {
        const n = f.links.length
        if (n) {
          const k = 'f:' + f.id; keys.push(k)
          kids.append(mkCheck([k], f.name, plural(n, 'link'), 'pdf-kid'))
        } else {
          const r = el('div', 'pdf-kid pdf-none'); r.append(el('span', 'pdf-name', f.name), el('span', 'pdf-count', 'no links'))
          kids.append(r)
        }
        if (f.note) { const k = 'fn:' + f.id; keys.push(k); kids.append(mkCheck([k], 'Notepad', '', 'pdf-kid pdf-sub')) }
      })
      allKeys.push(...keys)

      const linkTotal = s.folders.reduce((t, f) => t + f.links.length, 0)
      const row = el('div', 'pdf-sheet')
      const chev = el('button', 'pdf-chev'); chev.type = 'button'; chev.innerHTML = CHEV
      chev.setAttribute('aria-label', 'Show folders'); chev.setAttribute('aria-expanded', 'false')
      row.append(chev, mkCheck(keys, s.name || 'Untitled', plural(linkTotal, 'link')))
      const open = s.id === activeSheetId
      kids.hidden = !open
      chev.classList.toggle('open', open); chev.setAttribute('aria-expanded', String(open))
      chev.addEventListener('click', () => {
        kids.hidden = !kids.hidden
        chev.classList.toggle('open', !kids.hidden); chev.setAttribute('aria-expanded', String(!kids.hidden))
      })
      list.append(row, kids)
    })

    top.append(mkCheck(allKeys, 'Select all', '', 'pdf-all'), summary)
    box.append(top, list)
    if (!notesReady) box.append(el('div', 'pdf-hint', 'Notepads could not be loaded, so they are not listed.'))

    const actions = el('div', 'dlg-actions')
    const go = el('button', 'btn btn-accent', 'Export PDF')
    const cancel = el('button', 'btn btn-ghost', 'Cancel')
    cancel.onclick = close
    go.onclick = () => startExport()
    actions.append(go, cancel)
    box.append(actions)

    const sync = () => {
      boxes.forEach(({ input, keys }) => {
        const on = keys.filter(k => sel.has(k)).length
        input.disabled = !keys.length
        input.checked = keys.length > 0 && on === keys.length
        input.indeterminate = on > 0 && on < keys.length
      })
      const chosen = [...sel]
      const sheetCount = sheets.filter(s => chosen.some(k => keysOf(s).includes(k))).length
      const folders = chosen.filter(k => k.startsWith('f:')).length
      const notes = chosen.filter(k => k.startsWith('sn:') || k.startsWith('fn:')).length
      const links = sheets.reduce((t, s) => t + s.folders.reduce((u, f) => u + (sel.has('f:' + f.id) ? f.links.length : 0), 0), 0)
      summary.textContent = chosen.length
        ? `${plural(sheetCount, 'sheet')} · ${plural(folders, 'folder')} · ${plural(links, 'link')}${notes ? ' · ' + plural(notes, 'notepad') : ''}`
        : 'Nothing selected'
      go.disabled = chosen.length === 0
    }
    sync()
  }

  // ── Turn the picks into the data the PDF builder needs ─────────────
  const collect = () => sheets
    .filter(s => keysOf(s).some(k => sel.has(k)))
    .map(s => ({
      name: s.name,
      note: sel.has('sn:' + s.id) ? s.note : undefined,
      folders: s.folders
        .map(f => ({
          name: f.name,
          note: sel.has('fn:' + f.id) ? f.note : undefined,
          links: sel.has('f:' + f.id) ? f.links : []
        }))
        .filter(f => f.links.length || f.note)
    }))

  // ── Warning view: characters the PDF cannot draw ───────────────────
  const findProblems = chosen => {
    const places = []
    const seen = new Set()
    const scan = (where, value) => {
      const { bad } = cleanText(value)
      if (!bad.length) return
      places.push(where)
      bad.forEach(c => seen.add(c))
    }
    chosen.forEach(s => {
      scan(s.name || 'Untitled', s.name)
      if (s.note) scan(`${s.name} › notepad`, s.note)
      s.folders.forEach(f => {
        scan(`${s.name} › ${f.name}`, f.name)
        if (f.note) scan(`${s.name} › ${f.name} › notepad`, f.note)
        f.links.forEach(l => {
          const where = `${s.name} › ${f.name} › ${l.name || 'Untitled'}`
          scan(where, l.name); scan(where, l.url); scan(where, l.description)
        })
      })
    })
    return { places: [...new Set(places)], chars: [...seen] }
  }

  const showWarning = (chosen, problems) => {
    box.innerHTML = ''
    box.append(el('div', 'dlg-title', 'Some characters cannot be drawn'))
    const msg = el('div', 'dlg-msg')
    msg.append(
      `${plural(problems.places.length, 'item')} ${problems.places.length === 1 ? 'contains' : 'contain'} characters the PDF cannot draw, for example ${problems.chars.slice(0, 6).join(' ')}. ` +
      'They will appear as "?" in the PDF. Everything else is exported normally, and your saved data is not changed.'
    )
    box.append(msg)
    const list = el('ul', 'pdf-problems')
    problems.places.slice(0, 5).forEach(p => list.append(el('li', '', p)))
    if (problems.places.length > 5) list.append(el('li', '', `and ${problems.places.length - 5} more`))
    box.append(list)
    const actions = el('div', 'dlg-actions')
    const any = el('button', 'btn btn-accent', 'Export anyway')
    const back = el('button', 'btn btn-ghost', 'Back')
    any.onclick = () => makeFile(chosen)
    back.onclick = showPicker
    actions.append(any, back)
    box.append(actions)
  }

  const showError = () => {
    box.innerHTML = ''
    box.append(el('div', 'dlg-title', 'Could not create the PDF'))
    box.append(el('div', 'dlg-msg', 'Something went wrong while building the file. Your data is unchanged. Please try again.'))
    const actions = el('div', 'dlg-actions'); const ok = el('button', 'btn btn-accent', 'OK'); ok.onclick = close
    actions.append(ok); box.append(actions)
  }

  const makeFile = chosen => {
    try {
      const now = new Date()
      buildPdf(chosen, owner, now).save(`url-manager-${fileDate(now)}.pdf`)
      close()
    } catch (err) {
      console.error('PDF export failed', err)
      showError()
    }
  }

  const startExport = () => {
    const chosen = collect()
    if (!chosen.length) return
    const problems = findProblems(chosen)
    if (problems.places.length) showWarning(chosen, problems)
    else makeFile(chosen)
  }

  showPicker()
}
