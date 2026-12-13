import Capacitor
import UIKit

/**
 * Tells the web view on which side the system stands its vertical bar.
 *
 * On a foldable iPhone (iPhone Duo), in most poses, iOS no longer keeps a
 * status bar across the top: the camera, the clock and the status icons stand
 * in a vertical bar along one side of the screen, and native apps move their
 * tab bar into it. The page already knows how WIDE that bar is (it comes as a
 * horizontal safe area inset, `env(safe-area-inset-left|right)`), but a safe
 * area inset does not say what it is for: a landscape notch and an Android
 * cutout produce one too. `traitCollection.verticalBarEdge` (iOS 27.1) is the
 * only thing that says "this side holds a bar", so it is read here and handed
 * to the page, which then stands its own tabs there (src/composables/
 * useSideRail.ts, docs/design.md "The side rail").
 *
 * The trait resolves to leading or trailing, which follow the layout
 * direction, while the page needs a physical side to match the inset it
 * reads: the conversion is done here, once.
 *
 * File copied into the App target of the Xcode project (generated, not
 * versioned) by scripts/setup-ios.mjs, and registered by PjViewController.
 */
@objc(PjLayoutPlugin)
public class PjLayoutPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PjLayoutPlugin"
    public let jsName = "PjLayout"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getVerticalBarEdge", returnType: CAPPluginReturnPromise)
    ]

    /// The event the page listens to, and the key of its payload.
    static let changeEvent = "verticalBarEdgeChange"

    override public func load() {
        guard #available(iOS 27.1, *) else { return }
        // A value read once goes stale (the phone is opened, closed, turned
        // while the app runs): the plugin follows the traits the edge depends
        // on. The handler runs on the main thread, like every trait change.
        DispatchQueue.main.async { [weak self] in
            guard let self, let controller = self.bridge?.viewController else { return }
            // The registration lives as long as the controller: nothing to keep.
            controller.registerForTraitChanges(
                UITraitCollection.systemTraitsAffectingVerticalBarEdge
            ) { [weak self] (controller: UIViewController, _: UITraitCollection) in
                guard let self else { return }
                self.notifyListeners(
                    Self.changeEvent,
                    data: ["edge": Self.edge(of: controller.traitCollection)],
                    retainUntilConsumed: true
                )
            }
        }
    }

    @objc func getVerticalBarEdge(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let controller = self?.bridge?.viewController else {
                call.resolve(["edge": "none"])
                return
            }
            call.resolve(["edge": Self.edge(of: controller.traitCollection)])
        }
    }

    /// "left", "right", or "none" where the system stands no vertical bar.
    static func edge(of traits: UITraitCollection) -> String {
        guard #available(iOS 27.1, *) else { return "none" }
        let rightToLeft = traits.layoutDirection == .rightToLeft
        switch traits.verticalBarEdge {
        case .leading: return rightToLeft ? "right" : "left"
        case .trailing: return rightToLeft ? "left" : "right"
        default: return "none"
        }
    }
}
