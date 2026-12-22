import Capacitor
import UIKit

/**
 * Since Capacitor 5, a plugin defined in the app project (and not in a
 * package) has to be registered by hand: this controller replaces
 * CAPBridgeViewController in Main.storyboard ("Custom Class" field of the
 * view controller), which scripts/setup-ios.mjs sets on the scaffold, see
 * docs/app-widgets.md.
 *
 * Three plugins go through here: the home screen widgets
 * (docs/app-widgets.md), the watch (docs/app-watch.md) and the side of the
 * system's vertical bar on a foldable iPhone (PjLayoutPlugin).
 */
class PjViewController: CAPBridgeViewController {
    /**
     * `server.errorPath` (capacitor.config.ts) is the page for an Android
     * WebView too old for the app. The setting is shared by the two platforms,
     * and here Capacitor would load it on any interrupted navigation, a reload
     * over a reload included: the reader would lose their page.
     */
    override open func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        descriptor.errorPath = nil
        return descriptor
    }

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(PjWidgetsPlugin())
        bridge?.registerPluginInstance(PjWatchPlugin())
        bridge?.registerPluginInstance(PjLayoutPlugin())
    }
}
