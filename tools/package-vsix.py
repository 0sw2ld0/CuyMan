"""Paquete VSIX reproducible con la aplicación local y sus dependencias bloqueadas."""
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / 'vscode/package.json').read_text())
version = manifest['version']
if version != json.loads((root / 'package.json').read_text())['version'] or \
        manifest['publisher'] != 'cuycoders' or manifest['name'] != 'cuyman':
    raise ValueError('El VSIX debe ser cuycoders.cuyman y tener la misma versión que CuyMan')
engine = manifest['engines']['vscode']
out = root / 'dist/CuyMan.vsix'
out.parent.mkdir(exist_ok=True)
entries = {}
for name in ['extension.cjs', 'package.json', 'package.nls.json', 'package.nls.es.json', 'README.md']:
    entries['extension/' + name] = root / 'vscode' / name
entries['extension/LICENSE.txt'] = root / 'LICENSE'
for skill in (root / 'skills').glob('cuyman-*/SKILL.md'):
    entries['extension/app/' + skill.relative_to(root).as_posix()] = skill
for name in ['response-contract.js','load-runner.js','load-session.js','flow-load.js','public/generate-tests.js','public/load-plan.js','public/testing.js','public/testing.css',
             'agent-access.js','agent-tools.js','public/agents.js','public/context.js','public/discovery.js','public/agents.css',
             'package.json', 'server.js', 'openapi.js', 'mock.js', 'debug.js', 'public/tools.js', 'public/network.js', 'public/auth.js', 'public/auth-editor.js', 'public/tree.js', 'public/codegen.js', 'public/dynamic.js', 'public/response-view.js', 'public/autocomplete.js', 'public/variable-values.js', 'public/graphql.js', 'public/graphql-explorer.js', 'public/live.js', 'public/live-view.js', 'public/socket.js', 'public/session.js', 'public/live-editor.js', 'public/app-tree.js', 'public/run-steps.js', 'public/run-data.js', 'public/run-report.js', 'public/markdown-report.js', 'public/masker.js', 'public/collection-runner.js', 'public/tools.css','public/diff.js','flow-share.js', 'flow-request.js', 'public/flow-requests.js', 'public/flow-doctor.js', 'public/mock-capture.js', 'public/redact-request.js', 'public/workspace.js', 'public/workspace-dialog.js', 'public/flow-call.js', 'updates.js', 'public/curl-import.js', 'public/flow-edit.js', 'http.js', 'network.js', 'cookies.js', 'authorization.js', 'signatures.js', 'ntlm.js', 'preview.js', 'live.js', 'live-ws.js', 'live-io.js', 'live-mqtt.js', 'live-grpc.js', 'script-http.js', 'demo.js', 'scripts.js', 'script-worker.js', 'script-libraries.js', 'vscode.js',
             'workflows.js', 'flow-control.js', 'retry-queue.js', 'scheduler.js', 'client.js', 'public/flow-guides.js', 'public/flows.js', 'public/flows.css', 'public/flow-vars.js', 'public/flow-format.js', 'public/i18n.js', 'public/en-app.js', 'public/en-flows.js', 'public/en-tools.js', 'public/en-server.js', 'public/flow-json.js', 'public/flow-labels.js', 'public/flow-inspector.js', 'public/flow-sharing.js', 'public/flow-history.js', 'public/flow-steps.js', 'public/flow-canvas.js', 'public/flow-view.js',
             'public/retry-editor.js', 'public/retry-bulk.js',
             'public/html.js', 'public/app.js', 'public/app-editor.js', 'public/app-response.js', 'public/app-library.js', 'public/app-updates.js', 'public/app-actions.js', 'public/runner.js', 'public/transport.js', 'public/model.js', 'public/icons.js',
             'public/index.html', 'public/style.css', 'public/icon.png']:
    entries['extension/app/' + name] = root / name
# La extensión ejecuta el servidor HTTP. El SDK de MCP solo se usa desde la CLI.
packages = json.loads((root / 'package-lock.json').read_text())['packages']
required = set()
def include(package, parent=''):
    # Como Node, busca primero la copia propia de quien lo pide y luego la compartida.
    name = f'{parent}/node_modules/{package}'.lstrip('/')
    while name not in packages:
        parent = parent.rpartition('/node_modules/')[0]
        name = f'{parent}/node_modules/{package}'.lstrip('/')
    if name in required:
        return
    required.add(name)
    for dep in packages[name].get('dependencies', {}):
        include(dep, name)

include('quickjs-emscripten')
include('chai')
# Librerías de los scripts. Coinciden con script-libraries.js.
for name in ['ajv', 'buffer', 'cheerio', 'crypto-js', 'csv-parse', 'events', 'lodash', 'moment', 'tv4', 'uuid', 'xml2js']:
    include(name)
# De estos paquetes solo se incluyen los archivos que CuyMan usa. Los de lista vacía no se usan.
used = {'cheerio': ['lib/esm/'], 'cheerio-select': ['lib/esm/'], 'css-select': ['lib/esm/'], 'nth-check': ['lib/esm/'],
        'ajv': ['lib/'], 'crypto-js': ['crypto-js.js'], 'csv-parse': ['dist/cjs/sync.cjs'], 'lodash': ['lodash.js'],
        'moment': ['moment.js', 'locale/'], 'parse5': [], 'parse5-htmlparser2-tree-adapter': [], 'sax': ['dist/commonjs/'],
        'tv4': ['tv4.js'], 'uri-js': ['dist/es5/uri.all.js'], 'uuid': ['dist/cjs-browser/'],
        'xml2js': ['lib/bom.js', 'lib/builder.js', 'lib/defaults.js', 'lib/parser.js', 'lib/processors.js', 'lib/xml2js.js']}
include('croner')
include('yaml')
include('ws')
include('protobufjs')
for name in sorted(required):
    meta = packages[name]
    folder = root / name
    assert json.loads((folder / 'package.json').read_text())['version'] == meta['version']
    for file in folder.rglob('*'):
        if not file.is_file() or file.is_symlink() or 'node_modules' in file.relative_to(folder).parts:
            continue
        # protobufjs repite todo su código en dist, para navegadores.
        if name == 'node_modules/protobufjs' and file.relative_to(folder).parts[0] == 'dist':
            continue
        path = file.relative_to(folder).as_posix()
        keep = used.get(name.rpartition('node_modules/')[2])
        if keep is not None and path != 'package.json' and not path.startswith(('LICENSE', *keep)):
            continue
        if file.suffix in {'.js','.cjs','.mjs','.wasm','.json'} or file.name.startswith('LICENSE'):
            entries['extension/app/' + file.relative_to(root).as_posix()] = file
xml = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
<Metadata><Identity Language="es-ES" Id="cuyman" Version="{version}" Publisher="cuycoders"/>
<DisplayName>CuyMan</DisplayName><Description xml:space="preserve">{manifest['description']}</Description>
<Categories>Other</Categories><Icon>extension/app/public/icon.png</Icon><Properties>
<Property Id="Microsoft.VisualStudio.Code.Engine" Value="{engine}"/>
<Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui"/>
</Properties><License>extension/LICENSE.txt</License></Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Dependencies/>
<Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
<Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
</Assets></PackageManifest>"""
types = {'vsixmanifest':'text/xml','json':'application/json','html':'text/html','png':'image/png',
         'css':'text/css','wasm':'application/wasm','js':'text/javascript','mjs':'text/javascript','cjs':'text/javascript'}
for path in entries:
    types.setdefault(Path(path).suffix.lstrip('.') or 'txt','text/plain')
content = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + ''.join(
    f'<Default Extension="{ext}" ContentType="{mime}"/>' for ext,mime in sorted(types.items())) + '</Types>'
with ZipFile(out, 'w') as archive:
    def write(name, data):
        archive.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
    write('[Content_Types].xml', content)
    write('extension.vsixmanifest', xml)
    for path, file in sorted(entries.items()):
        write(path, file.read_bytes())
print(out, out.stat().st_size, 'bytes')
