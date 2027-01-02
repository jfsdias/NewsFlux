import SwiftUI
import UniformTypeIdentifiers
import UIKit

/// Receives a page or feed address and its title, and leaves them for the reader, which offers
/// Save and Follow source.
@objc(ShareController)
final class ShareController: UIViewController {
    private let model = ShareModel()

    override func viewDidLoad() {
        super.viewDidLoad()
        let host = UIHostingController(rootView: ShareView(model: model, open: { [weak self] in self?.openReader() }, close: { [weak self] in
            self?.extensionContext?.completeRequest(returningItems: nil)
        }))
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        Task { let share = await sharedContent(); model.address = share.address; model.title = share.title; model.ready = true }
    }

    /// The item's attributed title, or its content text when the title is missing or blank. Both are
    /// untrusted text; the reader treats them as data.
    static func sharedTitle(_ item: NSExtensionItem) -> String {
        [item.attributedTitle?.string, item.attributedContentText?.string].compactMap(\.self)
            .first { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } ?? ""
    }

    /// The address of the shared item, and its title.
    private func sharedContent() async -> (address: String?, title: String) {
        let items = (extensionContext?.inputItems as? [NSExtensionItem] ?? [])
        for item in items {
            for provider in item.attachments ?? [] where provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
                if let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL,
                   SafeAddress.web(url.absoluteString) != nil {
                    return (url.absoluteString, Self.sharedTitle(item))
                }
            }
            for provider in item.attachments ?? [] where provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                if let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String,
                   let found = Self.firstLink(text) {
                    return (found, Self.sharedTitle(item))
                }
            }
        }
        return (nil, "")
    }

    static func firstLink(_ text: String) -> String? {
        let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
        let range = NSRange(text.startIndex..., in: text)
        return detector?.matches(in: text, range: range).lazy.compactMap { $0.url?.absoluteString }
            .first { SafeAddress.web($0) != nil }
    }

    private func openReader() {
        guard let launch = model.address.flatMap({ Launch.subscribe($0, title: model.title ?? "") }) else { return }
        var responder: UIResponder? = self
        while let current = responder {
            if let application = current as? UIApplication {
                application.open(launch.link, options: [:]) { [weak self] opened in
                    if opened { self?.extensionContext?.completeRequest(returningItems: nil) } else { self?.leave(launch) }
                }
                return
            }
            responder = current.next
        }
        leave(launch)
    }

    /// The system did not open the app from here: the address waits for the next time it opens.
    private func leave(_ launch: Launch) {
        Outside.open(launch)
        model.waiting = true
    }
}

/// The share sheet's words, in the system's language: English or Portuguese.
enum ShareWords {
    private static var portuguese: Bool {
        Locale.preferredLanguages.first?.hasPrefix("pt") ?? false
    }

    static var title: String { portuguese ? "Abrir no NewsFlux" : "Open in NewsFlux" }
    static var waiting: String {
        portuguese ? "Pronto. Abra o NewsFlux para salvar ou seguir." : "Ready. Open NewsFlux to save or follow."
    }
    static var noAddress: String { portuguese ? "Não há endereço web aqui" : "There is no web address here" }
    static var noAddressHint: String {
        portuguese ? "Compartilhe uma página para abri-la no NewsFlux." : "Share a page to open it in NewsFlux."
    }
    static var cancel: String { portuguese ? "Cancelar" : "Cancel" }
    static var done: String { portuguese ? "Concluir" : "Done" }
}

@MainActor
final class ShareModel: ObservableObject {
    @Published var address: String?
    @Published var title: String?
    @Published var ready = false
    @Published var waiting = false
}

struct ShareView: View {
    @ObservedObject var model: ShareModel
    let open: () -> Void
    let close: () -> Void

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 16) {
                if let address = model.address {
                    Text(ShareWords.title).font(.title3.bold())
                    if let title = model.title, !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Text(title).font(.subheadline).foregroundStyle(.secondary).textSelection(.enabled)
                    }
                    Text(address).font(.footnote).foregroundStyle(.secondary).textSelection(.enabled)
                    if model.waiting {
                        Label(ShareWords.waiting, systemImage: "checkmark.circle")
                    } else {
                        Button(action: open) { Text(ShareWords.title).frame(maxWidth: .infinity) }
                            .buttonStyle(.borderedProminent).controlSize(.large)
                    }
                } else if model.ready {
                    Text(ShareWords.noAddress).font(.title3.bold())
                    Text(ShareWords.noAddressHint).foregroundStyle(.secondary)
                }
                Spacer()
            }
            .padding()
            .frame(maxWidth: .infinity, alignment: .leading)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(model.waiting ? ShareWords.done : ShareWords.cancel, action: close)
                }
            }
        }
        .tint(Color(red: 0xD9 / 255, green: 0x4A / 255, blue: 0x3D / 255))
    }
}
