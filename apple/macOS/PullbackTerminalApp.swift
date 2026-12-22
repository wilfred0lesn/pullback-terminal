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
                .tint(QS.bone)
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
            ForEach(ScreenGroup.allCases) { g in
                SwiftUI.Section(g.rawValue) {
                    // Settings har systemets egen plads i menuen, ⌘,
                    ForEach(Screen.visible(g.screens, owner: model.isOwner).filter { $0 != .settings }) { s in
                        if let k = s.shortcut { Button(s.title) { go(s) }.keyboardShortcut(KeyEquivalent(k)) } else { Button(s.title) { go(s) } }
                    }
                }
            }
            Divider()
            Button("Refresh") { shell.refresh() }.keyboardShortcut("r").disabled(model.phase != .loggedIn)
        }
        CommandGroup(replacing: .help) {}
    }

    private func go(_ p: Screen) { shell.place = p; openWindow(id: Shell.mainWindowID); shell.showMain() }
}
