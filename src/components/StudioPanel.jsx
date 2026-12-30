import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ACCENTS, DEFAULT_WIDGETS, MAX_SAVED_LOOKS, WIDGET_SIZES, usePreferences } from '../lib/PreferencesContext.jsx'
import {
  BACKDROPS, decodeLook, encodeLook, GAUGE_STYLES, GLASS_STYLES, LAYOUTS, PICTURE_PRINTS, matchesLook, NAV_STYLES,
  PALETTES, pickLook, PRESET_LOOKS, SKY_TIMES, TYPEFACES,
} from '../lib/looks.js'
import { clearScenePhoto, saveScenePhoto, useScenePhoto } from '../lib/scenePhoto.js'
import Icon from './Icons.jsx'

/** A small drawn preview of a look: its sky, its light, its ridge, its accent. */
function LookThumb({ look, dark }) {
  const colors = PALETTES[look.palette][dark ? 'dark' : 'light']
  const id = useId()
  return <svg className="look-thumb" viewBox="0 0 96 60" aria-hidden="true">
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={colors.sky[0]} /><stop offset="1" stopColor={colors.sky[1]} /></linearGradient></defs>
    <rect width="96" height="60" fill={`url(#${id})`} />
    {look.backdrop === 'aurora' && <path d="M20 8c14 8 22-6 36 3s22 2 40-5v24c-18 6-26-2-42 1S30 32 20 27z" fill={colors.glow} opacity=".55" />}
    {look.backdrop === 'orbit' && <g fill="none" stroke={colors.ridge} opacity=".7"><circle cx="66" cy="26" r="9" /><circle cx="66" cy="26" r="17" /><circle cx="66" cy="26" r="25" strokeDasharray="2 3" /></g>}
    {look.backdrop !== 'aurora' && look.backdrop !== 'plain' && <circle cx="66" cy={look.backdrop === 'orbit' ? 26 : 19} r={look.backdrop === 'orbit' ? 3 : 6.5} fill={colors.glow} />}
    {look.backdrop === 'tide'
      ? <g><rect y="33" width="96" height="27" fill={colors.canvas} /><path d="M0 37h96M0 42h96M0 48h96M0 55h96" stroke={colors.ridge} opacity=".45" /><path d="M58 37h16M54 42h24M50 48h32" stroke={colors.glow2} /></g>
      : look.backdrop !== 'orbit' && look.backdrop !== 'plain' && <g stroke={colors.ridge} fill={colors.canvas}><path d="m-2 46 22-6 14 3 16-19 10 11 8-6 14 14 16-3v24H-2z" /><path d="m-2 53 28-5 20-4 14-6 18 10 20 2v14H-2z" /></g>}
    <path d="m0 57 24-3 20 1 24-6 28 2" fill="none" stroke={colors.accent} strokeWidth="1.6" />
  </svg>
}

function Segmented({ label, options, value, onChange }) {
  return <div className="studio-field" role="group" aria-label={label}>
    <span className="studio-label">{label}</span>
    <div className="studio-segments">
      {Object.entries(options).map(([id, name]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}
    </div>
  </div>
}

function LookTab({ announce }) {
  const { preferences, resolvedTheme, updatePreferences, applyLook, resetAppearance } = usePreferences()
  const photo = useScenePhoto()
  const fileRef = useRef(null)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [photoError, setPhotoError] = useState('')
  const dark = resolvedTheme === 'dark'
  const isDark = (look) => look.theme === 'system' ? dark : look.theme === 'dark'
  const full = preferences.savedLooks.length >= MAX_SAVED_LOOKS

  const choosePhoto = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setPhotoError('')
    try {
      await saveScenePhoto(file)
      updatePreferences({ backdrop: 'photo' })
      announce('Your photo is now the backdrop.')
    } catch (error) { setPhotoError(error.message) }
  }

  const chooseBackdrop = (id) => {
    if (id === 'photo' && !photo) fileRef.current?.click()
    else updatePreferences({ backdrop: id })
  }

  const surprise = () => {
    const any = (options) => options[Math.floor(Math.random() * options.length)]
    applyLook({
      layout: preferences.layout,
      palette: any(Object.keys(PALETTES).filter((id) => id !== preferences.palette)),
      backdrop: any(['sky', 'range', 'aurora', 'tide', 'orbit']),
      typeface: any(Object.keys(TYPEFACES)),
      gaugeStyle: any(Object.keys(GAUGE_STYLES)),
      accentColor: 'palette',
    })
    announce('Shuffled the look.')
  }

  const saveLook = (event) => {
    event.preventDefault()
    const label = name.trim()
    if (!label || full) return
    const others = preferences.savedLooks.filter((item) => item.name !== label)
    updatePreferences({ savedLooks: [...others, { name: label, look: pickLook(preferences) }] })
    setName('')
    announce(`Saved ${label}.`)
  }

  const copyCode = async () => {
    const text = encodeLook(preferences)
    try {
      await navigator.clipboard.writeText(text)
      announce('Look code copied. Paste it into this panel on another device.')
    } catch {
      setCode(text)
      announce('Copy the look code from the box below.')
    }
  }

  const pasteCode = (event) => {
    event.preventDefault()
    const look = decodeLook(code, Object.keys(ACCENTS))
    if (!look) { announce('That is not a look code. It should start with VS1.'); return }
    applyLook(look)
    setCode('')
    announce('Look applied.')
  }

  return <>
    <section className="studio-section" aria-label="Looks">
      <div className="look-grid">
        {PRESET_LOOKS.map((preset) => <button key={preset.id} type="button" aria-pressed={matchesLook(preferences, preset.look)} onClick={() => applyLook(preset.look)}>
          <LookThumb look={preset.look} dark={isDark(preset.look)} /><span>{preset.label}</span>
        </button>)}
      </div>
      {preferences.savedLooks.length > 0 && <>
        <h3>Your looks</h3>
        <div className="look-grid">
          {preferences.savedLooks.map((item) => <div key={item.name} className="saved-look">
            <button type="button" aria-pressed={matchesLook(preferences, item.look)} onClick={() => applyLook(item.look)}>
              <LookThumb look={item.look} dark={isDark(item.look)} /><span>{item.name}</span>
            </button>
            <button type="button" className="saved-look-remove" aria-label={`Delete ${item.name}`}
              onClick={() => { updatePreferences({ savedLooks: preferences.savedLooks.filter((other) => other.name !== item.name) }); announce(`Deleted ${item.name}.`) }}><Icon name="close" size={13} /></button>
          </div>)}
        </div>
      </>}
      <form className="studio-inline" onSubmit={saveLook}>
        <label className="sr-only" htmlFor="look-name">Name this look</label>
        <input id="look-name" value={name} maxLength={28} onChange={(event) => setName(event.target.value)} placeholder={full ? 'Delete a look to save another' : 'Name this look'} disabled={full} />
        <button type="submit" className="secondary-button" disabled={!name.trim() || full}>Save look</button>
      </form>
      <Segmented label="Page layout" options={LAYOUTS} value={preferences.layout} onChange={(layout) => updatePreferences({ layout })} />
      {preferences.layout === 'paper' && <Segmented label="Pictures" options={PICTURE_PRINTS} value={preferences.picturePrint} onChange={(picturePrint) => updatePreferences({ picturePrint })} />}
      <button type="button" className="secondary-button studio-wide" onClick={surprise}><Icon name="shuffle" size={16} /> Surprise me</button>
    </section>

    <section className="studio-section">
      <h3>Color</h3>
      <Segmented label="Brightness" options={{ dark: 'Dark', light: 'Light', system: 'Match device' }} value={preferences.theme} onChange={(theme) => updatePreferences({ theme })} />
      <div className="studio-field" role="group" aria-label="Palette">
        <span className="studio-label">Palette</span>
        <div className="palette-row">
          {Object.entries(PALETTES).map(([id, palette]) => { const seed = palette[dark ? 'dark' : 'light']; return <button key={id} type="button" aria-pressed={preferences.palette === id} onClick={() => updatePreferences({ palette: id })}>
            <i aria-hidden="true" style={{ background: `linear-gradient(135deg, ${seed.canvas} 0 45%, ${seed.sky[1]} 45% 70%, ${seed.accent} 70%)` }} />{palette.label}
          </button> })}
        </div>
      </div>
      <div className="studio-field" role="group" aria-label="Accent">
        <span className="studio-label">Accent</span>
        <div className="accent-row">
          <button type="button" className="accent-auto" aria-pressed={preferences.accentColor === 'palette'} onClick={() => updatePreferences({ accentColor: 'palette' })}>From palette</button>
          {Object.entries(ACCENTS).map(([id, accent]) => <button key={id} type="button" className="accent-dot" aria-label={accent.label} title={accent.label} aria-pressed={preferences.accentColor === id}
            style={{ '--dot': dark ? accent.dark : accent.value }} onClick={() => updatePreferences({ accentColor: id })} />)}
          <label className="accent-dot accent-custom" title="Pick any color" data-active={preferences.accentColor === 'custom'} style={{ '--dot': preferences.customAccent }}>
            <span className="sr-only">Pick any accent color</span>
            <input type="color" value={preferences.customAccent} onChange={(event) => updatePreferences({ customAccent: event.target.value, accentColor: 'custom' })} />
          </label>
        </div>
        {preferences.accentColor === 'custom' && <small>Shifted lighter or darker when needed so text stays readable.</small>}
      </div>
    </section>

    <section className="studio-section">
      <h3>Backdrop</h3>
      <div className="backdrop-list" role="group" aria-label="Backdrop">
        {Object.entries(BACKDROPS).map(([id, item]) => <button key={id} type="button" aria-pressed={preferences.backdrop === id} onClick={() => chooseBackdrop(id)}>
          {id === 'photo'
            ? (photo ? <img className="look-thumb" src={photo} alt="" /> : <span className="look-thumb look-thumb-empty" aria-hidden="true"><Icon name="image" /></span>)
            : <LookThumb look={{ palette: preferences.palette, backdrop: id }} dark={dark} />}
          <span><strong>{item.label}</strong><small>{item.note}</small></span>
        </button>)}
      </div>
      {preferences.backdrop === 'sky' && <div className="sky-options">
        <label className="studio-toggle"><span>Weather follows my day<small>{preferences.skyWeather ? 'Clear when you are up, stormy when you are down.' : 'Off. The sky stays fair whatever your day does.'}</small></span><span className="switch"><input type="checkbox" checked={preferences.skyWeather} onChange={(event) => updatePreferences({ skyWeather: event.target.checked })} /><span aria-hidden="true" /></span></label>
        <Segmented label="Time of day" options={SKY_TIMES} value={preferences.skyTime} onChange={(skyTime) => updatePreferences({ skyTime })} />
      </div>}
      <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex="-1" aria-label="Choose a backdrop photo" onChange={choosePhoto} />
      {photoError && <p className="studio-error" role="alert">{photoError}</p>}
      {photo && <div className="studio-inline">
        <button type="button" className="secondary-button" onClick={() => fileRef.current?.click()}>Replace photo</button>
        <button type="button" className="secondary-button" onClick={() => { clearScenePhoto(); if (preferences.backdrop === 'photo') updatePreferences({ backdrop: 'sky' }) }}>Remove photo</button>
      </div>}
      <label className="studio-field studio-slider"><span className="studio-label">Strength <output>{preferences.backdropStrength}%</output></span>
        <input type="range" min="20" max="100" step="5" value={preferences.backdropStrength} onChange={(event) => updatePreferences({ backdropStrength: Number(event.target.value) })} />
      </label>
      <label className="studio-toggle"><span>Movement</span><span className="switch"><input type="checkbox" checked={preferences.backdropMotion} onChange={(event) => updatePreferences({ backdropMotion: event.target.checked })} /><span aria-hidden="true" /></span></label>
    </section>

    <section className="studio-section">
      <h3>Details</h3>
      <div className="studio-field" role="group" aria-label="Lettering">
        <span className="studio-label">Lettering</span>
        <div className="typeface-grid">
          {Object.entries(TYPEFACES).map(([id, face]) => <button key={id} type="button" aria-pressed={preferences.typeface === id} onClick={() => updatePreferences({ typeface: id })}>
            <b aria-hidden="true" style={{ fontFamily: face.display, fontStretch: face.stretch, fontWeight: face.weight }}>86.4</b><span>{face.label}</span>
          </button>)}
        </div>
      </div>
      <Segmented label="Score dial" options={GAUGE_STYLES} value={preferences.gaugeStyle} onChange={(gaugeStyle) => updatePreferences({ gaugeStyle })} />
      <Segmented label="Cards" options={GLASS_STYLES} value={preferences.glass} onChange={(glass) => updatePreferences({ glass })} />
      <Segmented label="Corners" options={{ compact: 'Sharp', rounded: 'Soft', 'extra-rounded': 'Round' }} value={preferences.cornerStyle} onChange={(cornerStyle) => updatePreferences({ cornerStyle })} />
      <Segmented label="Spacing" options={{ compact: 'Tight', comfortable: 'Regular', spacious: 'Roomy' }} value={preferences.density} onChange={(density) => updatePreferences({ density })} />
      <div className="studio-desktop-only"><Segmented label="Navigation" options={NAV_STYLES} value={preferences.navStyle} onChange={(navStyle) => updatePreferences({ navStyle })} /></div>
      <label className="studio-field"><span className="studio-label">Name in the greeting</span>
        <input value={preferences.greetingName} maxLength={24} placeholder="Josh" onChange={(event) => updatePreferences({ greetingName: event.target.value })} />
      </label>
    </section>

    <section className="studio-section">
      <h3>Use it on another device</h3>
      <p>Looks are saved on this device. Copy a code here and paste it there.</p>
      <button type="button" className="secondary-button studio-wide" onClick={copyCode}><Icon name="copy" size={15} /> Copy look code</button>
      <form className="studio-inline" onSubmit={pasteCode}>
        <label className="sr-only" htmlFor="look-code">Look code</label>
        <input id="look-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Paste a look code" spellCheck="false" autoComplete="off" />
        <button type="submit" className="secondary-button" disabled={!code.trim()}>Apply</button>
      </form>
      <button type="button" className="text-button studio-wide" onClick={() => { resetAppearance(); announce('Back to the default look.') }}>Reset the look</button>
    </section>
  </>
}

function CardsTab({ announce }) {
  const { preferences: { widgets }, setWidgets } = usePreferences()
  const [dragging, setDragging] = useState(null)
  const listRef = useRef(null)
  const home = useLocation().pathname === '/'

  const reorder = (from, to) => {
    if (to < 1 || to >= widgets.length || from === to) return
    const next = [...widgets]
    next.splice(to, 0, ...next.splice(from, 1))
    setWidgets(next.map((widget, order) => ({ ...widget, order })))
  }
  const patch = (id, change) => setWidgets(widgets.map((widget) => widget.id === id ? { ...widget, ...change } : widget))

  // Pointer events rather than HTML drag and drop, which does nothing on a touch screen.
  const onPointerMove = (event) => {
    if (dragging == null) return
    const from = widgets.findIndex((widget) => widget.id === dragging)
    // The list is longer than the panel, so holding a card near an edge scrolls it along.
    const pane = listRef.current.closest('.studio-body')
    const view = pane?.getBoundingClientRect()
    if (view && event.clientY < view.top + 40) pane.scrollTop -= 14
    else if (view && event.clientY > view.bottom - 40) pane.scrollTop += 14
    const rows = [...listRef.current.children]
    const to = rows.findIndex((row) => { const box = row.getBoundingClientRect(); return event.clientY >= box.top && event.clientY <= box.bottom })
    if (to > 0) reorder(from, to)
  }

  return <section className="studio-section">
    <p>Drag to reorder, pick a width, or switch a card off.{!home && <> These cards are on <Link to="/">Home</Link>.</>}</p>
    <ol className="card-list" ref={listRef}>
      {widgets.map((widget, index) => <li key={widget.id} data-dragging={dragging === widget.id} data-off={!widget.visible}>
        {widget.locked ? <span className="card-grip" aria-hidden="true" /> : <span className="card-grip" aria-hidden="true"
          onPointerDown={(event) => { event.currentTarget.setPointerCapture?.(event.pointerId); setDragging(widget.id) }}
          onPointerMove={onPointerMove} onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)}><Icon name="grip" size={18} /></span>}
        <strong>{widget.label}</strong>
        {widget.locked ? <small>Always first</small> : <>
          <label className="switch"><span className="sr-only">Show {widget.label}</span><input type="checkbox" checked={widget.visible} onChange={(event) => patch(widget.id, { visible: event.target.checked })} /><span aria-hidden="true" /></label>
          <div className="card-controls">
            <select aria-label={`${widget.label} width`} value={widget.size} disabled={!widget.visible} onChange={(event) => patch(widget.id, { size: event.target.value })}>
              {Object.entries(WIDGET_SIZES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <button type="button" className="icon-button" aria-label={`Move ${widget.label} up`} disabled={index <= 1} onClick={() => { reorder(index, index - 1); announce(`${widget.label} moved up.`) }}><Icon name="up" size={16} /></button>
            <button type="button" className="icon-button" aria-label={`Move ${widget.label} down`} disabled={index === widgets.length - 1} onClick={() => { reorder(index, index + 1); announce(`${widget.label} moved down.`) }}><Icon name="down" size={16} /></button>
          </div>
        </>}
      </li>)}
    </ol>
    <button type="button" className="text-button studio-wide" onClick={() => { setWidgets(DEFAULT_WIDGETS); announce('Home cards are back to the default layout.') }}>Reset the cards</button>
  </section>
}

/**
 * The customize panel. Deliberately not modal: the page stays live beside it, so every change
 * is its own preview and there is nothing to save.
 */
export default function StudioPanel({ tab, onTab, onClose }) {
  const [message, setMessage] = useState('')
  const panelRef = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const opener = document.activeElement
    panelRef.current?.focus()
    const onKey = (event) => { 
      const focused = document.activeElement
      if (event.key === 'Escape' && (focused === document.body || panelRef.current?.contains(focused))) closeRef.current()
     }
    document.addEventListener('keydown', onKey)
    document.documentElement.dataset.studio = 'open'
    return () => {
      document.removeEventListener('keydown', onKey)
      delete document.documentElement.dataset.studio
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])

  return <aside className="studio" ref={panelRef} role="dialog" aria-label="Customize" tabIndex="-1">
    <header>
      <div className="studio-segments" role="group" aria-label="What to customize">
        <button type="button" aria-pressed={tab === 'look'} onClick={() => onTab('look')}>Look</button>
        <button type="button" aria-pressed={tab === 'cards'} onClick={() => onTab('cards')}>Home cards</button>
      </div>
      <button type="button" className="icon-button" aria-label="Close customize" onClick={onClose}><Icon name="close" /></button>
    </header>
    <p className={message ? 'studio-message' : 'sr-only'} role="status">{message}</p>
    <div className="studio-body">{tab === 'cards' ? <CardsTab announce={setMessage} /> : <LookTab announce={setMessage} />}</div>
  </aside>
}
