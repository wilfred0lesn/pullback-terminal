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
                .frame(minWidth: 900, minHeight: 612)
                .environment(shell)
                .environment(shell.model)
                .preferredColorScheme(.dark)
                .tint(QS.bone)
        }
        .defaultSize(width: 1440, height: 900)
        .windowStyle(.hiddenTitleBar)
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
            Button("Open the terminal") { openWindow(id: Shell.mainWindowID); shell.showMain() }.keyboardShortcut("0")
        }
        CommandMenu("Go") {
            // Alle ark som i tegningshovedet. Settings har systemets egen plads i menuen, ⌘,
            ForEach(SheetTab.visible(owner: model.isOwner)) { t in
                SwiftUI.Section(t.rawValue) {
                    ForEach(t.places.filter { $0.allowed(model.isOwner) && $0 != .screen(.settings) }) { p in
                        switch p {
                        case .market: Button(p.title) { go(p) }.keyboardShortcut("2")
                        case .list: Button("All sheets") { go(p) }.keyboardShortcut("l")
                        case .screen(let s): if let k = s.shortcut { Button(s.title) { go(p) }.keyboardShortcut(KeyEquivalent(k)) } else { Button(s.title) { go(p) } }
                        }
                    }
                }
            }
            Divider()
            Button("Command line") { front(); shell.ask() }.keyboardShortcut("k").disabled(model.phase != .loggedIn)
            Button("Next pair") { shell.step(1) }.disabled(model.phase != .loggedIn)
            Button("Previous pair") { shell.step(-1) }.disabled(model.phase != .loggedIn)
            Button("Refresh") { shell.refresh() }.keyboardShortcut("r").disabled(model.phase != .loggedIn)
        }
        CommandGroup(replacing: .help) { Button("Key and shortcuts") { front(); shell.welcome = false; shell.help = true }.disabled(model.phase != .loggedIn) }
    }

    private func front() { openWindow(id: Shell.mainWindowID); shell.showMain() }
    private func go(_ p: Place) { shell.go(p); front() }
}
