const run = document.querySelector('#run')
const stages = [...document.querySelectorAll('.timeline span')]
const result = document.querySelector('#result')
const body = document.querySelector('#body')
const english = document.documentElement.lang.startsWith('en')
run.hidden = false
run.addEventListener('click', async () => {
  run.disabled = true
  for (const i of stages.keys()) {
    const ok = i === stages.length - 1
    stages.forEach((item, index) => item.classList.toggle('pending', index > i))
    result.classList.toggle('failed', !ok)
    result.textContent = english
      ? ok
        ? '200 OK · 2 retries'
        : '503 · Attempt ' + (i + 1) + ' of 3'
      : ok
        ? '200 OK · 2 reintentos'
        : '503 · Intento ' + (i + 1) + ' de 3'
    const data = english
      ? ok
        ? {available: true}
        : {error: 'Simulated failure', attempt: i + 1}
      : ok
        ? {disponible: true}
        : {error: 'Fallo simulado', intento: i + 1}
    body.textContent = JSON.stringify(data, null, 2)
    if (!ok) await new Promise(resolve => setTimeout(resolve, 500))
  }
  run.disabled = false
})

const choices = document.querySelectorAll('[data-shot]')
const shot = document.querySelector('#shot')
for (const choice of choices) {
  choice.addEventListener('click', () => {
    for (const other of choices) other.setAttribute('aria-pressed', String(other === choice))
    document.querySelector('#zoom').href = shot.src = choice.dataset.shot
    shot.alt = choice.dataset.alt
  })
}
