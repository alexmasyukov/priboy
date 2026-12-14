// Filtered noise for surf and impact sounds, created only after a user gesture.
export function soundscape() {
  let context, buffer, surf, filter
  let enabled = false, paused = false

  function noiseNode() {
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    return source
  }

  function toggle() {
    if (!context) {
      context = new AudioContext()
      buffer = context.createBuffer(1, context.sampleRate * 5, context.sampleRate)
      const samples = buffer.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1
      surf = context.createGain()
      surf.gain.value = 0
      filter = context.createBiquadFilter()
      filter.type = 'lowpass'
      const noise = noiseNode()
      noise.connect(filter).connect(surf).connect(context.destination)
      noise.start()
    }

    enabled = !enabled
    if (enabled && !paused) context.resume()
    else context.suspend()
    return enabled
  }

  function splash(speed) {
    if (!enabled) return
    const now = context.currentTime
    const noise = noiseNode()
    const low = context.createBiquadFilter()
    low.frequency.setValueAtTime(160, now)
    low.frequency.exponentialRampToValueAtTime(2600, now + 0.28)
    low.frequency.exponentialRampToValueAtTime(350, now + 1.4)
    const volume = context.createGain()
    volume.gain.setValueAtTime(0.045 * speed, now)
    volume.gain.exponentialRampToValueAtTime(0.001, now + 1.6)
    noise.connect(low).connect(volume).connect(context.destination)
    noise.start()
    noise.stop(now + 1.7)
  }

  function update(t, wind) {
    if (!enabled) return
    const swell = 0.55 + 0.25 * Math.sin(t * 1.2) + 0.18 * Math.cos(t * 2.16)
    filter.frequency.setTargetAtTime(300 + 920 * swell, context.currentTime, 0.1)
    surf.gain.setTargetAtTime(wind * (0.004 + swell * 0.012), context.currentTime, 0.15)
  }

  function pause(value) {
    paused = value
    if (!enabled) return
    if (paused) context.suspend()
    else context.resume()
  }

  return { toggle, splash, update, pause }
}
