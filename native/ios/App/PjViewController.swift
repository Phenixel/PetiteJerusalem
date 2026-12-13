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
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(PjWidgetsPlugin())
        bridge?.registerPluginInstance(PjWatchPlugin())
        bridge?.registerPluginInstance(PjLayoutPlugin())
    }
}
