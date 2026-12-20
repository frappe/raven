import Capacitor
import CoreMotion

/// The phone's tilt for the page (contract: apps/web/src/native/motion.ts). Core Motion asks for no
/// permission; the page's own deviceorientation events wait for a tap on iOS.
@objc(RavenMotionPlugin)
public class RavenMotionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RavenMotionPlugin"
    public let jsName = "RavenMotion"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
    ]
    private static let degreesPerRadian = 180 / Double.pi
    private let motion = CMMotionManager()

    // start() sends "tilt" events { beta, gamma } in degrees, as deviceorientation names them.
    @objc func start(_ call: CAPPluginCall) {
        motion.deviceMotionUpdateInterval = 1.0 / 30
        motion.startDeviceMotionUpdates(to: .main) { [weak self] reading, _ in
            guard let attitude = reading?.attitude else { return }
            let tilt = ["beta": attitude.pitch * Self.degreesPerRadian, "gamma": attitude.roll * Self.degreesPerRadian]
            self?.notifyListeners("tilt", data: tilt)
        }
        call.resolve()
    }

    @objc func stop(_ call: CAPPluginCall) {
        motion.stopDeviceMotionUpdates()
        call.resolve()
    }
}
