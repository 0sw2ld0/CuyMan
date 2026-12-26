import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cookieHeader, cookieJar} from '../cookies.js'

const names = (jar, url) => jar.match(url).map(c => c.name + '=' + c.value)
const saved = (text, url) => cookieJar().set(text, url)

test('cada cookie vuelve solo a su servidor, su ruta y sus subdominios', () => {
  const jar = cookieJar()
  jar.set('sesion=1; Path=/', 'https://api.cuy.pe/login')
  jar.set('todos=2; Domain=cuy.pe; Path=/', 'https://api.cuy.pe/login')
  jar.set('ruta=3', 'https://api.cuy.pe/admin/entrar')
  assert.deepEqual(names(jar, 'https://api.cuy.pe/admin/panel'), ['ruta=3', 'sesion=1', 'todos=2'])
  assert.deepEqual(names(jar, 'https://api.cuy.pe/administrador'), ['sesion=1', 'todos=2'])
  assert.deepEqual(names(jar, 'https://web.cuy.pe/'), ['todos=2'])
  assert.deepEqual(names(jar, 'https://otrocuy.pe/'), [])
})

test('Secure exige HTTPS o un servidor local, y los prefijos exigen sus condiciones', () => {
  const jar = cookieJar()
  assert.ok(!jar.set('a=1; Secure', 'http://api.cuy.pe/'))
  assert.ok(jar.set('a=1; Secure', 'https://api.cuy.pe/'))
  assert.deepEqual(names(jar, 'http://api.cuy.pe/'), [])
  assert.ok(jar.set('b=1; Secure', 'http://127.0.0.1:8080/'))
  assert.deepEqual(names(jar, 'http://127.0.0.1:9000/'), ['b=1'])
  assert.ok(!saved('__Secure-a=1', 'https://api.cuy.pe/'))
  assert.ok(!saved('__Host-a=1; Secure; Path=/x', 'https://api.cuy.pe/'))
  assert.ok(saved('__Host-a=1; Secure; Path=/', 'https://api.cuy.pe/'))
})

test('rechaza dominios ajenos, sufijos compartidos y textos inválidos', () => {
  for (const [text, url] of [
    ['a=1; Domain=google.com', 'https://api.cuy.pe/'],
    ['a=1; Domain=pe', 'https://api.cuy.pe/'],
    ['a=1; Domain=com.pe', 'https://banco.com.pe/'],
    ['a=1; Domain=github.io', 'https://alguien.github.io/'],
    ['a=1; Domain=0.0.1', 'http://127.0.0.1/'],
    ['sin-valor', 'https://api.cuy.pe/'],
    ['=1', 'https://api.cuy.pe/'],
    ['a=1\r\nX: 2', 'https://api.cuy.pe/'],
    ['a=' + 'x'.repeat(5000), 'https://api.cuy.pe/']
  ])
    assert.ok(!saved(text, url), text.slice(0, 40))
})

test('caduca, reemplaza, borra y limita las cookies', () => {
  const jar = cookieJar(),
    url = 'https://api.cuy.pe/'
  jar.set('a=1; Max-Age=60', url)
  jar.set('a=2; Max-Age=60', url)
  assert.deepEqual(names(jar, url), ['a=2'])
  jar.set('a=; Max-Age=0', url)
  assert.deepEqual(names(jar, url), [])
  jar.set('b=1; Expires=Wed, 21-Oct-2015 07:28:00 GMT', url)
  jar.set('c=1; Expires=Fri, 31 Dec 2100 00:00:00 GMT', url)
  assert.deepEqual(names(jar, url), ['c=1'])
  assert.equal(jar.remove({domain: 'api.cuy.pe', name: 'c', path: '/'}), 1)
  for (let i = 0; i < 130; i++) jar.set('n' + i + '=1', url)
  assert.equal(jar.all().length, 100)
  assert.equal(jar.all()[0].name, 'n30')
  const copy = jar.clone()
  copy.clear()
  assert.equal(jar.all().length, 100)
})

test('la cabecera Cookie escrita a mano tiene prioridad', () => {
  const jar = cookieJar()
  jar.set('a=guardada', 'https://api.cuy.pe/')
  jar.set('b=guardada', 'https://api.cuy.pe/')
  const cookies = jar.match('https://api.cuy.pe/')
  assert.equal(cookieHeader(['a=manual'], cookies), 'a=manual; b=guardada')
  assert.equal(cookieHeader(undefined, cookies), 'a=guardada; b=guardada')
  assert.equal(cookieHeader(undefined, []), undefined)
})
