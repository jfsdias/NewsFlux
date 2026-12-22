import SwiftUI
import UniformTypeIdentifiers
import UIKit

/// Receives a page or feed address and leaves it for the reader, which looks for its feeds.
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
        Task { model.address = await sharedAddress(); model.ready = true }
    }

    private func sharedAddress() async -> String? {
        let items = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        for provider in items where provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
            if let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL,
               SafeAddress.web(url.absoluteString) != nil { return url.absoluteString }
        }
        for provider in items where provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
            if let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String,
               let found = Self.firstLink(text) { return found }
        }
        return nil
    }

    static func firstLink(_ text: String) -> String? {
        let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
        let range = NSRange(text.startIndex..., in: text)
        return detector?.matches(in: text, range: range).lazy.compactMap { $0.url?.absoluteString }
            .first { SafeAddress.web($0) != nil }
    }

    private func openReader() {
        guard let launch = model.address.flatMap(Launch.subscribe) else { return }
        // Kept for the next time the app opens, in case the system does not open it from here.
        Outside.open(launch)
        guard let url = URL(string: "newsflux://open/home") else { return }
        var responder: UIResponder? = self
        while let current = responder {
            if let application = current as? UIApplication {
                application.open(url, options: [:]) { [weak self] opened in
                    if opened { self?.extensionContext?.completeRequest(returningItems: nil) } else { self?.model.waiting = true }
                }
                return
            }
            responder = current.next
        }
        model.waiting = true
    }
}

@MainActor
final class ShareModel: ObservableObject {
    @Published var address: String?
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
                    Text("Follow this site in NewsFlux").font(.title3.bold())
                    Text(address).font(.footnote).foregroundStyle(.secondary).textSelection(.enabled)
                    if model.waiting {
                        Label("Ready. Open NewsFlux to choose the feed.", systemImage: "checkmark.circle")
                    } else {
                        Button(action: open) { Text("Find feeds").frame(maxWidth: .infinity) }
                            .buttonStyle(.borderedProminent).controlSize(.large)
                    }
                } else if model.ready {
                    Text("There is no web address here").font(.title3.bold())
                    Text("Share a page or a feed to follow it in NewsFlux.").foregroundStyle(.secondary)
                }
                Spacer()
            }
            .padding()
            .frame(maxWidth: .infinity, alignment: .leading)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(model.waiting ? "Done" : "Cancel", action: close) }
            }
        }
        .tint(Color(red: 0xD9 / 255, green: 0x4A / 255, blue: 0x3D / 255))
    }
}
