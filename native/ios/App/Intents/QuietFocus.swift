import AppIntents
import Foundation

enum AllowedNotifications: String, AppEnum, Codable {
    case all, digest, none

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Notifications"
    static let caseDisplayRepresentations: [AllowedNotifications: DisplayRepresentation] = [
        .all: "New stories and digest",
        .digest: "Digest only",
        .none: "None",
    ]
}

/// Settings > Focus > (a Focus) > Focus Filters > NewsFlux.
struct QuietFocus: SetFocusFilterIntent {
    static let title: LocalizedStringResource = "Choose notifications"
    static let description: IntentDescription? = "Choose what NewsFlux may notify about while this Focus is on."

    /// Empty when the Focus ends: the system runs the filter again without a choice.
    @Parameter(title: "Allow") var allow: AllowedNotifications?

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "Notifications", subtitle: "\(Self.name(allow ?? .all))")
    }

    func perform() async throws -> some IntentResult {
        SharedStore.shared.save(.focus, allow ?? .all)
        Signal.post()
        return .result()
    }

    static var current: AllowedNotifications { SharedStore.shared.read(.focus) ?? .all }

    private static func name(_ value: AllowedNotifications) -> String {
        switch value {
        case .all: "New stories and digest"
        case .digest: "Digest only"
        case .none: "None"
        }
    }
}
