# CuyMan

English · [Español](README.md)

CuyMan is a local, open-source HTTP client for testing APIs, chaining services into flows and exchanging JSON collections with Postman. It runs as a Mac app, in the browser and as a Visual Studio Code extension, in English or Spanish. The code is under the [MIT license](LICENSE). The app and the extension work without an account.

![CuyMan showing a response from the sample API](docs/cuyman.png)

This is a short guide. The [Spanish README](README.md) is the full reference, with every option, limit and example.

## What you can do

- Send HTTP requests with params, headers, JSON, forms, GraphQL and files, and organize them in collections and environments.
- Authorize with API key, OAuth 2.0 and 1.0, JWT, AWS Signature, Digest, NTLM, Hawk, ASAP, Akamai EdgeGrid, Bearer or Basic, and inherit it from the folder or collection.
- Run a whole collection from the app, with CSV or JSON data and a JUnit report.
- Follow redirects, keep cookies between requests, open compressed responses and work with your company's proxy and certificates.
- Import Postman collections, OpenAPI or Swagger contracts and cURL commands, and export to Postman v2.1.
- View responses as JSON, HTML, images or PDF, and search inside them.
- Generate a request's code in cURL, JavaScript, Python or Java, and explore a GraphQL API's schema.
- Watch server-sent events (SSE) as they arrive and talk over WebSocket, Socket.IO, MQTT and gRPC.
- Write Postman-compatible scripts with `pm.test`, `pm.expect` and `pm.sendRequest`.
- Generate tests from a response or a contract.
- Load test a single request or a whole flow, with each service's p95 and errors shown live on the canvas.
- Compare one request across environments and simulate an API with the mock server.
- Chain HTTP services and Bash tasks into visual flows with conditions, parallel branches, lists and retries.
- Schedule flows with cron and get slow-response alerts, even while the app is closed.
- Share flows as readable JSON files and debug them step by step.
- Map dependencies, check the impact of a response change and create collections from source code.
- Automate from the terminal, or from AI agents over MCP with per-agent permissions.

## Download for Mac

[**Download CuyMan.dmg**](https://github.com/0sw2ld0/CuyMan/releases/latest/download/CuyMan.dmg) · [SHA-256](https://github.com/0sw2ld0/CuyMan/releases/latest/download/CuyMan.dmg.sha256) · [Releases](https://github.com/0sw2ld0/CuyMan/releases) · [Changelog (Spanish)](CHANGELOG.md)

The universal app for macOS 13 or later bundles Node.js and the VS Code extension. It is signed with a Developer ID and notarized by Apple. Open the DMG, drag **CuyMan** to **Applications** and open the installed copy. The window uses local port 4177, so close any other server on that port first.

**Updates.** The Mac app checks for updates when it opens and periodically while you use it. You can install a new version or postpone it. CuyMan downloads it, verifies the signature, installs it and reopens. To change the automatic check, open **Settings**, toggle **Check for updates when CuyMan opens** and click **Save**. You can also check manually from **CuyMan → Check for Updates…** or **Settings → Check for updates**. When a new version opens, it also updates the VS Code extension if it is installed in the default profile.

The app includes the command-line tool. To use it in a Terminal session, define this function.

```sh
cuyman() {
  local contents="/Applications/CuyMan.app/Contents"
  "$contents/MacOS/node" "$contents/Resources/app/cli.js" "$@"
}
cuyman --help
```

## Run from source

You need Node.js 22 or later and a modern browser. On macOS you can double-click [Abrir CuyMan.command](Abrir%20CuyMan.command), or start it from a terminal.

```sh
git clone https://github.com/0sw2ld0/CuyMan.git
cd CuyMan
npm ci --ignore-scripts
npm start
```

Open [CuyMan in your browser](http://127.0.0.1:4177) and stop the server with Ctrl+C. If the port is busy, pick another one with `CUYMAN_PORT=4180 node server.js`. Each origin has its own storage.

## Getting started

| Option | How to start | Local port |
| --- | --- | --- |
| Mac app | Install the DMG and open CuyMan from Applications | 4177 |
| Browser | Run the source code and open `http://127.0.0.1:4177` | 4177 |
| Visual Studio Code | Install the extension and run **CuyMan: Open HTTP client** | 4178 |

**First request.** On first launch CuyMan creates the **Users API** and **HTTP tests** sample collections and a **Local** environment whose `baseUrl` points to the built-in test API. Select **Users API → List users**, set `limite` to `2` in **Params** and click **Send** (⌘ + Enter). To try your own API, click **+**, enter the URL and click **Save**.

The test API answers under `/api` on the same port. Its routes and data are in Spanish and reset when the server stops: `/api/usuarios` (list, create, read, update and delete fake users), `/api/uuid` (a new UUID) and `/api/eco` (echoes the method, params, headers and body).

**First flow.** Save the [sample UUID flow](docs/UUID.cuyman.flow.json), open **Import → CuyMan flow**, choose the file and click **Review flow**, then **Open as draft** and **Run**. The first step gets a UUID and the second sends it to the echo service. Both steps call port 4177, so use the Mac app or the browser. You can also open **Flows → Examples** for guided copies that use the local API.

## Language

The interface is available in English and Spanish. Open **Settings** in the bottom bar, choose **Language** and click **Save**. The window reloads in the new language.

- **Automatic (system language)** is the default. It uses Spanish when your first preferred language is a Spanish variant and English otherwise. In the Mac app it follows the system language.
- **Español** and **English** pin the language. Each client stores its own choice, so the Mac app, the browser and VS Code are set separately.
- Local server messages and scheduled-flow alerts, including macOS notifications, are translated too. The Mac app menus follow the system language, and the VS Code commands follow the editor's language.
- Sample collections and flow examples are created in the active language. Data you already saved doesn't change.
- The test API data, the CLI and the MCP server stay in Spanish.

## Requests and scripts

The top bar switches between **Requests** and **Flows** and opens **Agents**, **Mock**, **VS Code**, **Import** and **Export**. On the right you pick the active environment, open **Manage environments** and switch between light and dark themes.

- The sidebar has **Collections** and **History**. Collection options let you rename it, set its **Authorization**, edit **Collection variables**, add a **New request** or **New folder**, **Run**, **Export to Postman** or **Delete** it. Drag requests and folders to reorder them, or use **Move up**, **Move down** and **Move to** in their options.
- The editor has **Params**, **Headers**, **Body**, **Authorization**, **Scripts** and **Options**. The body can be **None**, JSON, **Text**, form-data, x-www-form-urlencoded, **Binary file** or GraphQL. Variables like `{{baseUrl}}` resolve from local, iteration data, environment, collection and global values, in that order.
- Type `{{` in any field to pick a variable. Hover a variable to see its current value and where it comes from. Secret values stay hidden until you click **Show**. More than 80 dynamic variables with Postman's names, such as `{{$guid}}`, `{{$randomEmail}}` or `{{$randomPrice}}`, generate a different test value each time. They also work in scripts and in the HTTP steps of flows.
- **Response** shows JSON, HTML, images and PDF. The HTML preview runs no scripts and loads nothing from the internet until you click **Load external images and styles**. ⌘ + F searches the response.
- **Code** writes the request in cURL, JavaScript (fetch), Python (requests) or Java (HttpClient), with resolved values and credentials. OAuth 2.0 and JWT read the token from the `TOKEN` environment variable. So does ASAP. AWS Signature and NTLM are only exported to cURL, and Digest to cURL and Python. OAuth 1.0, Hawk and EdgeGrid aren't exported; a comment tells you what's missing.
- With a GraphQL body, **Explore schema** lists the server's operations and builds the query from the arguments and fields you check.
- A `text/event-stream` response shows each event as it arrives. **Stop** closes the connection and keeps what was received. The timeout only counts until the server starts responding.
- For a WebSocket, choose the **WS** method or type a `ws://` or `wss://` address and click **Connect**. Send text, JSON or a binary file from **Message**. Connections use the request's headers, authorization and cookies, and your proxy and certificates. Live connections only work in the app; collection runs skip them.
- **Socket.IO** (server version 3 or later): the URL path is the namespace. Set the connection data (`auth`) in **Options**, and the event name, argument list and acknowledgement in **Message**.
- **MQTT** 3.1.1 and 5, over `mqtt://`, `mqtts://`, `ws://` or `wss://`: list the topics in **Subscriptions**, and set the topic, QoS and retain flag in **Message**. Use Basic Auth for the username and password.
- **gRPC** over `grpc://` or `grpcs://`: **Load services** asks the server through reflection, or reads your `.proto` files. Unary calls and all three kinds of streaming work, with messages written as JSON.
- form-data accepts several files, up to 25 MiB per request. Files are only kept in the open tab, so pick them again after reopening a request.
- **Scripts** runs JavaScript **Before sending** and **After the response**, in a QuickJS sandbox with Chai and Postman's usual libraries: `CryptoJS`, `_`, `cheerio`, `tv4` and `xml2Json` as globals, and `ajv`, `moment`, `uuid`, `xml2js` and others through `require`. As in Postman, anything assigned without `var`, `let` or `const`, like `utils = {…}` in the collection, is available to the request's later scripts. Imported scripts stay off until you review them and turn on **Run scripts**. Results show in **Response → Tests**.
- Shortcuts (⌘ on Mac, Ctrl elsewhere): ⌘ + Enter sends or cancels, ⌘ + S saves, ⌘ + K searches requests, ⌘ + F searches the response and ⌘ + O opens a new request.
- **Settings** also sets the **Timeout in seconds**, from 1 to 120, and turns **Follow redirects** and **Store and send cookies during the session** on or off for every request. **Options** in a request overrides both.

Unsaved changes to requests and flows are kept as local drafts and restored when you reopen the same client.

## Authorization

Set **Authorization** in a request, a folder or a collection. **Inherit**, the default for new requests, uses the nearest folder that has one and then the collection. When you give a collection its authorization, you can also apply it to the requests that had none.

- **API Key** goes in a header or a URL parameter. **Digest Auth** answers the server's challenge, so each send makes two requests. **AWS Signature** signs with Signature v4. **JWT Bearer** signs a JSON payload with a secret (HS) or a PEM private key (RS, PS, ES, EdDSA).
- **OAuth 2.0** requests the token when you send, reuses it while it's valid and renews it. For **Browser sign-in**, register the callback URL shown in the form with your provider, for example `http://127.0.0.1:4177/oauth/callback`, and click **Get token**. It uses PKCE. Tokens stay in the local server's memory and are lost when you close CuyMan.
- What you type in secret fields lasts only for the session. To keep it, save it in a variable and use a reference like `{{token}}`.
- Credentials are recomputed on each hop within the same server and never sent to another origin.
- **OAuth 1.0** signs with HMAC, RSA or PLAINTEXT, in a header or in the URL. Get the token outside CuyMan. **Hawk** signs with SHA-256 or SHA-1. **ASAP** creates a short-lived JWT with your private key. **Akamai EdgeGrid** uses the client token, access token and client secret from your `.edgerc`.
- **NTLM** answers a Windows server's challenge with NTLM v2, so each send makes three requests. It doesn't work with servers that require Extended Protection (EPA) or only accept Kerberos.
- Digest and NTLM don't work with load tests or live connections.

## Run a collection

Click **Run** in the options of a collection or folder. Choose the requests, the iterations and the delay. With **CSV or JSON data**, each row is an iteration and its columns become `{{variables}}`, up to 1000 rows. Imported scripts stay off until you check them. Each result opens to show its tests, console and response, and you can download a JUnit or JSON report. A status of 400 or higher counts as a failure even if its tests pass. The run uses the saved version of each request, the active environment and the session cookies.

**Save as example** keeps a text response, up to 200 KB, with the saved request. Examples are imported from and exported to Postman.

## Redirects, cookies and network

CuyMan follows up to 10 redirects and lists each hop in **Response → Headers**. 301 and 302 turn a POST into a GET, 303 does it for every method except HEAD, and 307 and 308 keep the method and body. Credentials such as `Authorization` or `Cookie` are not resent to another origin.

Cookies go back only to the server that sent them. They live in memory and are deleted when you close CuyMan. **Cookies** in the bottom bar lists them. Flow steps and load tests send a single request, without following redirects or using cookies.

Responses compressed with gzip, deflate, Brotli or Zstandard are opened automatically everywhere, including flows, scripts, the CLI and MCP.

**Network** in the bottom bar applies to requests, scripts, flows and load tests:

- **Proxy**: none, the system one (`HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY` and `NO_PROXY`, or the macOS settings) or a manual HTTP or HTTPS proxy with user and password. Servers on this computer never use it. SOCKS and automatic proxies (PAC) are not supported.
- **Your own certificate authority**: a PEM file, or the certificates installed on this computer.
- **Client certificates (mTLS)**: PEM with its key, or `.p12` or `.pfx` with a passphrase, tied to one server.
- **Unverified servers**: when a certificate fails, the response explains why and offers **Allow this certificate** for that server and port only.

These settings are stored in `~/.cuyman/network.json`, which only your user can read. Passwords and passphrases are not encrypted there. The CLI and MCP don't read this file. They use their own options.

## Import and export

**Import** shows one card per source: **Postman**, **OpenAPI / Swagger**, **Paste cURL** and **CuyMan flow**.

- **Postman** adds a copy of a Postman v2 collection or environment.
- **OpenAPI / Swagger** turns a local JSON or YAML file (up to 5 MiB) into a collection of up to 1000 requests. You can fix each server URL before importing.
- **Paste cURL** parses a single command locally, without a shell. You can also paste a cURL command into the URL bar or click **Import cURL** in the request bar.
- **CuyMan flow** opens a shared `.cuyman.flow.json` file as a draft.

**Export** in the top bar, or **Export to Postman** in a collection's options, downloads a collection (Postman v2.1) or an environment as JSON. In the **Flows** view, **Export** opens **Share**.

## Generate tests

In a request, click **Tests → Generate tests**. Start from the **Last response**, a **Manual example** or a **Contract** status from an imported OpenAPI file. **Add to script** appends `pm.test` checks to the post-response script. **Create separate case** opens a draft with its own checks. From the terminal, `cuyman generate-tests contract.yaml > tests.postman_collection.json` builds a collection with tests without contacting any service.

## Load tests

In a request, click **Tests → Load test** and set **Concurrent users**, **Requests per user**, **Pause per user (ms)** and **p95 target (ms)**. Confirm you have permission and click **Start load test**. Every request is real and may change data. You get mean, p50, p90, p95, p99, max and requests per second, and **Export JSON** saves the report without URLs, headers or bodies. Limits: 1 to 20 users, up to 500 requests and two minutes per run.

For a flow, click **Flows → Load**. Each virtual user runs the current canvas from the start, including unsaved changes, without touching cron or the run history. During the test, **View on canvas** shows each service's p95, errors and attempts in green, amber or red. The CLI offers `cuyman load` and `cuyman flow load`.

## Mock server

Click **Mock** and open **Quick guide · Your first mock**. Pick an example such as **Get user**, leave the port at 0 and click **Start server**. **Try route** makes a real call, and **Create request** opens it in the HTTP client. Use **Add route** for your own method, path, status, delay and body, then **Apply changes**. **Temporary failure** returns a set number of errors before the normal response, which is handy for practicing retries, and **Create parallel flow** builds a flow that uses it. The mock listens on `127.0.0.1` only and is discarded when CuyMan quits.

## Compare environments and the Keychain

**Compare** sends the same request with 2 to 8 environments and shows the status, time, size and changed fields against the first one. Each request is real.

In the Mac app, **Authorization → Keychain** stores a Bearer token or Basic password in the macOS Keychain, tied to one allowed origin. The collection only keeps a reference such as `{{vault:token-qa}}`. The browser, VS Code, flows, the CLI and MCP can't read it.

## Flows

Open **Flows** to see the **API monitor** example. The toolbar has **New**, **Share**, **Schedule**, **Save** and **Run**, and the canvas tools are **Requests**, **+ HTTP**, **+ Bash**, **+ Condition**, **+ Parallel**, **Examples**, **Debug**, **Load** and **Arrange**.

- **Canvas.** Drag the green success dot or the red error dot onto another step to connect them, or drop it on empty space to create a step. Zoom with the buttons, a pinch or ⌘ + scroll. Press **1** to fit the flow and **0** for 100%. **Expand** fills the window. Undo and redo with ⌘Z and ⇧⌘Z.
- **Collection requests.** **Requests**, or **Create flow** in the options of a collection or folder, adds whole requests as steps with their body, authorization and scripts. Steps share variables and cookies, so a token saved by one script works in the next steps. Scripts from imported collections stay off until you check them. A step updates from the collection when you save, test or run the flow. Attached files, the Keychain and non-HTTP protocols aren't supported.
- **Doctor.** Checks the flow without sending anything: missing or empty variables, and which request's script saves them. In the run history, each call opens like a regular request with a diagnosis of what failed.
- **Share the whole workspace.** **Export → Share the whole workspace** saves collections, environments, global variables and flows in one file. Tokens and passwords stay out unless you choose to include them, and scripts arrive turned off. The other person opens it with **Import → Workspace**.
- **Mocks from real calls.** Create mocks from a response, from a call in the run history or from a whole flow run. **Use in an environment** copies your environment and points it to the mock server.
- **Reports for agents.** Export a response, a flow run or a collection run to Markdown so Claude, Codex or another agent can review it. Recognized tokens and passwords are hidden.
- **Run history.** **Delete** removes the runs of this flow or of every flow. Open a row and click **Delete this run** to remove just one.
- **Variables.** Use `{{name}}` in HTTP steps or `"$CUYMAN_VAR_name"` in Bash. Assign each variable a fixed value, a copy from an environment, or a field from an earlier step: click **Test service** or **View JSON**, check the fields and click **Link fields**.
- **Conditions.** **+ Condition** offers **Decide by status code or JSON**, **Refresh token on 401** (refreshes the token and repeats the request once) and **Retry after an error** (1 to 5 retries with a doubling delay).
- **Parallel branches.** **+ Parallel** adds branches that meet at a **Join**. Use **Add branch** or **Nest** for more, and choose **All branches succeed** or **At least one succeeds**. **Concurrent branches** limits how many run at once, **Automatic retries** repeats a failed branch, and **Retry failed branches** reruns only the ones that failed.
- **For each item.** Next to a JSON list, **For each item** runs the target step once per item, **Sequential** or **In parallel** (2 to 64 at once), with optional **Retries** and **Delay (ms)**. **Run history → Rerun failed** lets you fix each failed item's JSON, use **Bulk edit** and **Retry selection**.
- **Schedule and alerts.** Set a **Slow response threshold (ms)** on HTTP steps. In **Schedule**, enter a cron expression and time zone, check **Turn on schedule**, click **Apply** and then **Save**. Alerts appear in CuyMan and, if you allow it, as macOS notifications.
- **Background.** On macOS, `cuyman background install` installs a per-user agent that runs cron while CuyMan is closed, as long as you're signed in and the Mac is awake.
- **Share.** **Share** downloads or copies a `.cuyman.flow.json` file. Headers and JSON bodies are stored as readable objects, and older files with text fields still import. Recognized credentials become variables to fill in, and responses, history and fixed values are left out. Review the file before sending it.
- **Live status.** While a flow runs, each running step glows blue, sends out waves and counts the seconds. Its border and mark then show how it ended in green, gold or red: success, slow or error.
- **Debug.** **Debug** pauses before the first step. Set breakpoints, then use **Step**, **Continue** or **Stop**. **Run from here** runs the draft from the selected step.

**Bash runs real commands as your user.** Review every branch before running or scheduling a flow. The CLI and MCP need explicit permission to run flows that contain Bash.

## Agents and code discovery

Click **Agents** in the top bar. **Map** shows how collections, variables and flow steps connect. **Impact** compares an old and a new JSON response and lists the requests, flow steps and scripts that may be affected. **From code** scans Spring Boot, NestJS, Express and FastAPI controllers locally and builds a collection without running the project. **Skills** installs three agent skills (`cuyman-discover`, `cuyman-impact`, `cuyman-verify`) for Codex, Claude Code or other compatible agents. **MCP permissions** grants and revokes per-agent access. None of these need an AI model.

## CLI

Run `cuyman --help` (or `node cli.js --help` from the source folder). The CLI's messages are in Spanish.

```sh
cuyman GET http://127.0.0.1:4177/api/uuid
cuyman run ejemplos/Pruebas.postman_collection.json -e ejemplos/Local.postman_environment.json --scripts --json
cuyman flow run ejemplos/UUID.cuyman.flow.json --json --outputs
cuyman discover ./src --base-url http://127.0.0.1:8080 > services.postman_collection.json
cuyman serve --open
```

Use `--body-file photo.png` to send a file as the body. To repeat a collection, use `--iterations N` or `--iteration-data file.csv`. `--folder` runs a single folder, `--delay-ms` waits between requests and `--junit report.xml` saves a report for your CI. OAuth 2.0 works with client credentials or password. Browser sign-in only works in the app.

Add `-L` to follow redirects and `--no-cookies` to stop sharing cookies within a `run`. `--proxy URL|system`, `--cacert`, `--cert`, `--key` and `-k` also work with `flow`, `load` and `mcp`. The certificate passphrase is read from `CUYMAN_CERT_PASSPHRASE`.

Exit codes: 0 success, 1 HTTP, network or test failure, 2 invalid configuration, 130 canceled.

## MCP

`cuyman mcp` starts a local stdio server that reads the JSON files in `ejemplos` by default. To add it to Codex from the project root:

```sh
codex mcp add cuyman -- "$(command -v node)" "$PWD/cli.js" mcp --dir "$PWD/ejemplos" --allow-scripts
```

It offers ten tools, such as `cuyman_request`, `cuyman_run`, `cuyman_run_flow`, `cuyman_context` and `cuyman_impact`. Scripts need `--allow-scripts`, saved flows need `--saved-flows` and Bash needs `--allow-bash`. `cuyman_run` also accepts `folder`, `iterations` and `data`, and `file` sends a base64 file as the body. Pass `redirects: true` to follow redirects. Start it with `--agent name --require-policy` to block requests until you grant access in **Agents → MCP permissions**.

## VS Code

In the CuyMan top bar, click **VS Code → Install in VS Code**, or [download CuyMan.vsix](https://github.com/0sw2ld0/CuyMan/raw/main/dist/CuyMan.vsix) and use **Extensions → Install from VSIX**. In a trusted workspace, open the Command Palette (⌘⇧P) and run **CuyMan: Open HTTP client**, or open a selected URL from the context menu. The extension runs its own server on port 4178 and keeps its data separate. See the [extension README](vscode/README.md).

## Data and limits

- The server listens on `127.0.0.1` and checks the origin and a session token. It can reach your local network, so check imported targets.
- Collections, environments and preferences are stored in plain text in each client. Literal passwords and tokens in **Authorization** are not saved or exported.
- Flows and their last 200 run entries are stored per port in `~/.cuyman/flows-<port>.json`.
- Supported methods: GET, POST, PUT, PATCH, DELETE, HEAD and OPTIONS. JSON requests up to 2 MiB, responses up to 8 MiB once decompressed and imports up to 5 MiB.

## Development

```sh
npm run lint
npm test
npm run test:e2e
npm run vsix
```

Interface text is written in Spanish with `t('…')` from [public/i18n.js](public/i18n.js). The Spanish text is the key, and its English translation goes in [en-app.js](public/en-app.js), [en-flows.js](public/en-flows.js), [en-tools.js](public/en-tools.js) or [en-server.js](public/en-server.js). `npm test` checks that every key has a translation. To publish a release, follow [DESPLIEGUE.md](DESPLIEGUE.md) (in Spanish).

## License

The code is under the [MIT license](LICENSE). Cuyturo is CuyMan's mascot. Dependencies keep their own licenses.
