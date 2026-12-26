// Informe JUnit de una ejecución, que entienden GitHub Actions, GitLab, Jenkins y otros.
const escape = value =>
  String(value ?? '')
    // eslint-disable-next-line no-control-regex -- XML no admite estos caracteres ni escapados.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
function tag(name, attributes, children = []) {
  const head = [name, ...Object.entries(attributes).map(([key, value]) => key + '="' + escape(value) + '"')].join(' ')
  if (!children.length) return ['<' + head + '/>']
  return ['<' + head + '>', ...children.flat().map(line => '  ' + line), '</' + name + '>']
}
const seconds = ms => ((ms ?? 0) / 1000).toFixed(3)

// Un suite por solicitud. El estado HTTP es un caso más, porque un 4xx o 5xx también cuenta como fallo.
export function junit(name, reports) {
  let tests = 0,
    failures = 0,
    errors = 0,
    skipped = 0
  const suites = reports.map(report => {
    const suite = report.name + (report.iteration ? ` [${report.iteration}]` : '')
    const own = {tests: 0, failures: 0, errors: 0, skipped: 0}
    const testCase = (title, ms, child) => {
      own.tests++
      return tag('testcase', {name: title, classname: suite, time: seconds(ms)}, child ? [child] : [])
    }
    const cases = []
    if (report.error) {
      own.errors++
      cases.push(testCase(report.method, report.ms, tag('error', {message: report.error})))
    } else if (report.skipped) {
      own.skipped++
      cases.push(testCase(report.method, 0, tag('skipped', {})))
    } else {
      const failed = report.status >= 400
      if (failed) own.failures++
      cases.push(
        testCase('HTTP ' + report.status, report.ms, failed && tag('failure', {message: 'HTTP ' + report.status}))
      )
    }
    for (const test of report.tests) {
      if (test.skipped) own.skipped++
      else if (test.ok === false) own.failures++
      cases.push(
        testCase(
          test.name,
          0,
          test.skipped ? tag('skipped', {}) : test.ok === false && tag('failure', {message: test.error ?? test.name})
        )
      )
    }
    tests += own.tests
    failures += own.failures
    errors += own.errors
    skipped += own.skipped
    return tag('testsuite', {name: suite, ...own, time: seconds(report.ms)}, cases)
  })
  const time = seconds(reports.reduce((total, {ms}) => total + (ms ?? 0), 0))
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    ...tag('testsuites', {name, tests, failures, errors, skipped, time}, suites)
  ]
    .join('\n')
    .concat('\n')
}
