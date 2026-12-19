import AppKit
import Security
import WebKit

enum VaultError: Error { case invalid, failed, destination, missing }

// Solo los elementos de este servicio. La vista recibe nombres y orígenes, nunca valores.
struct VaultStore {
    let service: String
    init(service: String = "com.cuycoders.cuyman.vault") { self.service = service }

    private func query(_ name: String? = nil) -> [String: Any] {
        var q: [String: Any] = [kSecClass as String:kSecClassGenericPassword,
                                 kSecAttrService as String:service]
        if let name { q[kSecAttrAccount as String] = name }
        return q
    }

    func list() throws -> [[String:String]] {
        var q = query()
        q[kSecReturnAttributes as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitAll
        var result: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &result)
        if status == errSecItemNotFound { return [] }
        guard status == errSecSuccess, let rows = result as? [[String:Any]] else { throw VaultError.failed }
        return rows.compactMap { row -> [String:String]? in
            guard let name = row[kSecAttrAccount as String] as? String,
                  let origin = row[kSecAttrComment as String] as? String else { return nil }
            return ["name":name, "origin":origin]
        }.sorted { $0["name"]! < $1["name"]! }
    }

    func save(_ name: String, origin: String, value: String) throws {
        guard !value.isEmpty, value.utf8.count <= 4096, !value.contains("\n"), !value.contains("\r"),
              let url = URL(string:origin), url.host != nil, url.user == nil, url.password == nil,
              url.path.isEmpty, url.query == nil, url.fragment == nil,
              url.scheme == "https" || (url.scheme == "http" && ["localhost","127.0.0.1","[::1]"].contains(url.host ?? "")) else {
            throw VaultError.invalid
        }
        var q = query(name)
        q[kSecAttrLabel as String] = "CuyMan · " + name
        q[kSecAttrComment as String] = origin
        q[kSecValueData as String] = Data(value.utf8)
        let status = SecItemAdd(q as CFDictionary, nil)
        if status == errSecDuplicateItem {
            var existing = query(name)
            existing[kSecAttrComment as String] = origin
            let change = [kSecValueData as String:Data(value.utf8)]
            guard SecItemUpdate(existing as CFDictionary,change as CFDictionary) == errSecSuccess else { throw VaultError.destination }
        } else if status != errSecSuccess { throw VaultError.failed }
    }

    func remove(_ name: String) throws {
        guard SecItemDelete(query(name) as CFDictionary) == errSecSuccess else { throw VaultError.failed }
    }

    func use(_ name: String, origin: String) throws -> String {
        var q = query(name)
        q[kSecAttrComment as String] = origin
        q[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &result)
        if status == errSecItemNotFound { throw VaultError.missing }
        guard status == errSecSuccess, let data = result as? Data, let value = String(data:data,encoding:.utf8) else {
            throw VaultError.failed
        }
        return value
    }
}

@MainActor
final class Vault: NSObject, WKScriptMessageHandlerWithReply {
    private let store = VaultStore()
    private let pipe: FileHandle
    init(pipe: FileHandle) { self.pipe = pipe }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
        let frame = message.frameInfo, source = frame.securityOrigin
        do {
            guard frame.isMainFrame, source.protocol == "http", source.host == "127.0.0.1",
                  source.port == 4177, frame.request.url?.path == "/",
                  let body = message.body as? [String:String], let action = body["action"] else { throw VaultError.invalid }
            if action == "list" { replyHandler(try store.list(),nil); return }
            guard let name = body["name"], name.range(of:"^[a-zA-Z0-9_.-]{1,64}$",options:.regularExpression) != nil else { throw VaultError.invalid }
            let origin = body["origin"] ?? ""
            switch action {
            case "save": try store.save(name,origin:origin,value:body["value"] ?? "")
            case "remove": try store.remove(name)
            case "authorize":
                let ticket = UUID().uuidString
                let secret = try store.use(name,origin:origin)
                var data = try JSONSerialization.data(withJSONObject:["ticket":ticket,"origin":origin,"name":name,"secret":secret])
                data.append(10)
                try pipe.write(contentsOf:data)
                replyHandler(ticket,nil)
                return
            default: throw VaultError.invalid
            }
            replyHandler(true,nil)
        } catch VaultError.invalid { replyHandler(nil,localized("Revisa el nombre, el valor y el destino HTTPS o local.", "Check the name, the value and the HTTPS or local destination.")) }
        catch VaultError.destination { replyHandler(nil,localized("Ese nombre ya existe para otro destino. Elige otro nombre.", "That name already exists for another destination. Choose a different name.")) }
        catch VaultError.missing { replyHandler(nil,localized("El secreto no existe o pertenece a otro destino.", "The secret doesn't exist or belongs to another destination.")) }
        catch { replyHandler(nil,localized("No se pudo acceder al Llavero de macOS.", "Couldn't access the macOS Keychain.")) }
    }
}
