import Foundation
import Security

/// The server address and API key, in the Keychain: this device only, after the first unlock, and
/// shared with the extensions by the App Group.
enum SessionVault {
    private static let base: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword,
        kSecAttrService: "NewsFlux session",
        kSecAttrAccount: "miniflux",
        kSecAttrAccessGroup: SharedStore.group,
        kSecUseDataProtectionKeychain: true,
    ]

    static func load() -> Session? {
        var query = base
        query[kSecReturnData] = true
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data
        else { return nil }
        return try? JSONDecoder().decode(Session.self, from: data)
    }

    @discardableResult
    static func save(_ session: Session) -> Bool {
        guard let data = try? JSONEncoder().encode(session) else { return false }
        let values: [CFString: Any] = [
            kSecValueData: data,
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        let status = SecItemUpdate(base as CFDictionary, values as CFDictionary)
        if status == errSecItemNotFound {
            return SecItemAdd(base.merging(values) { $1 } as CFDictionary, nil) == errSecSuccess
        }
        return status == errSecSuccess
    }

    static func clear() { SecItemDelete(base as CFDictionary) }
}
