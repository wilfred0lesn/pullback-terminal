// macOS-appen: hovedvindue, menulinje, indstillinger og menupunkter.
import SwiftUI

@main struct PullbackTerminalApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var shell: Shell

    init() {
        let s = Shell()
        _shell = State(initialValue: s)
        AppDelegate.shell = s
    }

    var body: some Scene {
        Window("Pullback Terminal", id: Shell.mainWindowID) {
            MainWindow()
                .frame(minWidth: 860, minHeight: 560)
                .environment(shell)
                .environment(shell.model)
                .preferredColorScheme(.dark)
                .tint(QS.bone)
        }
        .defaultSize(width: 1240, height: 820)
        .windowToolbarStyle(.unified)
        .commands { ShellCommands(shell: shell) }

        Settings {
            SettingsView()
                .environment(shell)
                .environment(shell.model)
                .preferredColorScheme(.dark)
        }

        MenuBarExtra {
            MenuPanel()
                .environment(shell)
                .environment(shell.model)
                .preferredColorScheme(.dark)
        } label: {
            MenuLabel(shell: shell, model: shell.model)
        }
        .menuBarExtraStyle(.window)
    }
}

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
    static weak var shell: Shell?

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Kun mørkt tema, også i dialoger og menulinjens vindue
        NSApp.appearance = NSAppearance(named: .darkAqua)
        Self.shell?.start()
    }
    /// Menulinjen lever videre, når vinduet lukkes
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    /// Klik på Dock-ikonet
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        Self.shell?.showMain()
        return false
    }
}

struct ShellCommands: Commands {
    let shell: Shell
    let model: AppModel
    @Environment(\.openWindow) private var openWindow

    init(shell: Shell) { self.shell = shell; model = shell.model }

    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            Button("Open terminal") { openWindow(id: Shell.mainWindowID); shell.showMain() }.keyboardShortcut("0")
        }
        CommandMenu("Go") {
            ForEach(Array(Screen.allCases.enumerated()), id: \.element) { i, s in
                Button(s.title) { go(.screen(s)) }.keyboardShortcut(KeyEquivalent(Character(String(i + 1))))
            }
            Divider()
            ForEach(TerminalPage.visible(owner: model.isOwner)) { p in Button(p.title) { go(.web(p.id)) } }
            Divider()
            Button("Refresh") { shell.refresh() }.keyboardShortcut("r").disabled(model.phase != .loggedIn)
        }
        CommandGroup(replacing: .help) {}
    }

    private func go(_ p: Place) { shell.place = p; openWindow(id: Shell.mainWindowID); shell.showMain() }
}

extension TerminalPage {
    static func visible(owner: Bool) -> [TerminalPage] { all.filter { owner || !$0.ownerOnly } }
}
