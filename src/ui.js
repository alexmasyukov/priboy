import * as T from 'three'

const paths = {
  horizon: 'M2 14h20M6 14a6 6 0 0 1 12 0M12 2v3M4 6l2 2M20 6l-2 2M5 18h14M9 22h6',
  mesh: 'M3 17L9 3l12 5-2 13zM9 3l4 10 8-5M3 17l10-4 6 8',
  side: 'M3 5h18v14H3zM3 14l6-3 4 2 8-4',
  cloud: 'M7 19a5 5 0 1 1 1-10 6 6 0 0 1 11.6 2.4A4 4 0 0 1 19 19z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5',
  eye: 'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  waves: 'M2 6q2.5 -3 5 0t5 0 5 0 5 0M2 12q2.5 -3 5 0t5 0 5 0 5 0M2 18q2.5 -3 5 0t5 0 5 0 5 0',
  pause: 'M8 5v14M16 5v14',
  play: 'M6 4v16l14-8z',
  wind: 'M3 8h10a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M4 16h9a3 3 0 1 1-3 3',
  chevron: 'M5 9l7 7 7-7',
  reset: 'M3 4v6h6M3.7 10A8.5 8.5 0 1 1 4 16',
  mute: 'M11 4L5 9H2v6h3l6 5zM16 9l6 6M16 15l6-6',
  sound: 'M11 4L5 9H2v6h3l6 5zM15 8q4 4 0 8M18 5q7 7 0 14',
  expand: 'M3 9V4h5M16 4h5v5M21 15v5h-5M8 20H3v-5',
  shrink: 'M8 4v5H3M21 9h-5V4M16 20v-5h5M3 15h5v5',
  settings: 'M3 7h4m5 0h9M3 17h9m5 0h4M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M17 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  mouse: 'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0zM12 6v4',
  home: 'M3 10l9-7 9 7v10H3zM9 20v-7h6v7',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  drop: 'M12 3v12M6 9l6 6 6-6M4 18q2 3 4 1t4 0 4 0 4 0'
}

const byId = id => document.getElementById(id)

function icon(el, name, label) {
  if (label) el.setAttribute('aria-label', label)
  if (el.ariaLabel) el.title = el.ariaLabel

  el.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="${name === 'pause' ? 3.7 : 2}" stroke-linecap="round" stroke-linejoin="round">
    <path d="${paths[name]}"/></svg>`
}

function thumbnails(renderer, makeObject) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-0.98, 0.98, 0.86, -0.86, 0.1, 30)
  camera.position.set(2.3, 1.95, 3.1)
  camera.lookAt(0, 0, 0)
  const lamp = new T.DirectionalLight(0xfff6da, 3.2)
  lamp.position.set(-3, 6, 2)
  scene.add(lamp, new T.HemisphereLight(0xf1f9ff, 0x999aaa, 1.86))
  renderer.setSize(192, 168, false)

  for (const button of document.querySelectorAll('[data-shape]')) {
    const kind = button.dataset.shape
    const mesh = makeObject(kind, kind === 'ball' ? 1.35 : 1)
    scene.add(mesh)
    renderer.render(scene, camera)
    button.querySelector('img').src = renderer.domElement.toDataURL()
    scene.remove(mesh)
  }
}

export function controls(state, renderer, makeObject, actions) {
  thumbnails(renderer, makeObject)
  document.querySelectorAll('[data-icon]').forEach(el => icon(el, el.dataset.icon))
  const coast = document.body.classList.contains('coast')
  const lab = document.body.classList.contains('lab')
  const realistic = document.body.classList.contains('realism')
  if (realistic) document.querySelector('[data-mode="surface"]').textContent = 'Вода'
  byId(realistic ? 'realism' : lab ? 'lab' : coast ? 'coast' : 'bay').setAttribute('aria-current', 'page')
  const hint = byId('instruction')
  let timer

  function message(text, notify = false) {
    hint.parentElement.classList.toggle('notice', notify)
    clearTimeout(timer)
    hint.textContent = text
    timer = setTimeout(() => {
      hint.parentElement.classList.remove('notice')
      hint.textContent = 'Тяните для поворота · Колесо для масштаба'
    }, 3600)
  }

  const panels = { weather: 'wind-panel', settings: 'prefs' }

  if (coast || lab) {
    panels.tools = 'object-tools'
    byId('object-tools').hidden = true
  }

  function close() {
    const open = Object.values(panels).some(name => !byId(name).hidden)

    for (const [id, name] of Object.entries(panels)) {
      byId(name).hidden = true
      byId(id).ariaExpanded = 'false'
    }

    return open
  }

  for (const [id, name] of Object.entries(panels)) {
    byId(id).onclick = () => {
      const show = byId(name).hidden
      close()
      byId(name).hidden = !show
      byId(id).ariaExpanded = String(show)
    }
  }

  for (const key of ['wind', 'height']) {
    byId(key).value = state[key]
    byId(key).oninput = e => {
      state[key] = Number(e.target.value)
      const label = state[key] + (key === 'wind' ? ' м/с' : ' м')
      byId(key + '-value').value = label
      if (key === 'wind') byId('reading').textContent = label
    }
    byId(key).dispatchEvent(new Event('input'))
  }

  function choose(attr, update) {
    const buttons = document.querySelectorAll('[data-' + attr + ']')

    for (const button of buttons) {
      button.onclick = () => {
        for (const option of buttons) option.ariaPressed = String(option === button)
        update(button.dataset[attr])
      }
    }
  }

  if (lab) {
    choose('mode', actions.mode)
    byId('wave').onclick = actions.wave
    byId('side').onclick = actions.side
  }

  choose('rate', rate => state.rate = Number(rate))

  function selectedObject() {
    const button = document.querySelector('[data-shape="' + state.shape + '"]')
    byId('selection').textContent = button.textContent + ' · ' + byId('size').value
    byId('tools').querySelector('img').src = button.querySelector('img').src
  }

  choose('shape', shape => {
    state.shape = shape
    selectedObject()
  })

  selectedObject()

  function resize(delta) {
    state.size = Math.round(10 * (state.size + delta)) / 10
    byId('less').disabled = state.size <= 0.6
    byId('more').disabled = state.size >= 3.2
    byId('size').value = state.size.toFixed(1).replace('.', ',') + ' м'
    selectedObject()
  }

  byId('less').onclick = () => resize(-0.2)
  byId('more').onclick = () => resize(0.2)

  function pause(value) {
    state.paused = value
    actions.pause(value)
    icon(byId('pause'), value ? 'play' : 'pause', value ? 'Продолжить' : 'Пауза')
    clearTimeout(timer)
    hint.parentElement.classList.toggle('notice', value)
    hint.textContent = value ? 'На паузе · Пробел для продолжения' : 'Нажмите на воду, чтобы бросить'
  }

  byId('pause').onclick = () => pause(!state.paused)

  byId('audio').onclick = () => {
    const on = actions.sound()
    icon(byId('audio'), on ? 'sound' : 'mute', on ? 'Выключить звук' : 'Включить звук')
  }

  byId('full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
  if (!document.fullscreenEnabled) byId('full').hidden = true

  document.onfullscreenchange = () => {
    const full = document.fullscreenElement
    icon(byId('full'), full ? 'shrink' : 'expand', full ? 'Выйти из полноэкранного режима' : 'На весь экран')
  }

  byId('home').onclick = () => {
    actions.home()
    close()
  }

  byId('reset').onclick = () => {
    pause(false)
    actions.reset()
    close()
  }

  byId('drop').onclick = () => {
    close()
    actions.drop()
  }

  function toggleView() {
    close()
    const hidden = document.body.classList.toggle('clean')
    actions.clean(hidden)
  }

  byId('hide').onclick = toggleView

  window.addEventListener('keydown', e => {
    if (e.code === 'KeyH' && !e.repeat && !e.metaKey && !e.ctrlKey) toggleView()
    if (e.key === 'Escape') {
      if (document.body.classList.contains('clean')) toggleView()
      else close()
    }

    if (e.target.tagName === 'INPUT') return
    if (e.code === 'Space') {
      e.preventDefault()
      if (!e.repeat) pause(!state.paused)
    }
  })

  return { message, pause, close, toggleView }
}
