import {test} from 'node:test'
import assert from 'node:assert/strict'
import {serviceGrade} from '../public/load-plan.js'
import {summarize} from '../load-session.js'

const stats = (changes = {}) => ({count: 20, errors: 0, errorPercent: 0, slow: 0, p95: 100, ...changes})

test('el semáforo de cada servicio separa espera, objetivo, límite y crítico', () => {
  assert.equal(serviceGrade(undefined, 1000), 'idle')
  assert.equal(serviceGrade(stats({count: 0, p95: null}), 1000), 'idle')
  assert.equal(serviceGrade(stats(), 1000), 'good')
  assert.equal(serviceGrade(stats({p95: 700}), 1000), 'good')
  assert.equal(serviceGrade(stats({p95: 701}), 1000), 'warn')
  assert.equal(serviceGrade(stats({slow: 1}), 1000), 'warn')
  assert.equal(serviceGrade(stats({count: 21, errors: 1, errorPercent: 4.76}), 1000), 'warn')
  assert.equal(serviceGrade(stats({errors: 1, errorPercent: 5}), 1000), 'bad')
  assert.equal(serviceGrade(stats({p95: 1001}), 1000), 'bad')
})

test('un error recuperado por el flujo avisa sin marcar el servicio como crítico', () => {
  const renewed = stats({count: 200, errors: 100, errorPercent: 50})
  assert.equal(serviceGrade(renewed, 1000), 'bad')
  assert.equal(serviceGrade(renewed, 1000, 100), 'warn')
  assert.equal(serviceGrade(renewed, 1000, 90), 'bad')
  assert.equal(serviceGrade(stats({count: 200, errors: 100, errorPercent: 50, p95: 1200}), 1000, 100), 'bad')
})

test('el semáforo usa el umbral propio del servicio con estadísticas reales', () => {
  const samples = Array.from({length: 20}, (_, i) => ({ms: i < 19 ? 50 : 400, status: 200}))
  assert.equal(serviceGrade(summarize(samples, 1000, {thresholdMs: 300}), 300), 'warn')
  assert.equal(serviceGrade(summarize(samples, 1000, {thresholdMs: 1000}), 1000), 'good')
  samples[0].status = 503
  assert.equal(serviceGrade(summarize(samples, 1000, {thresholdMs: 1000}), 1000), 'bad')
})
