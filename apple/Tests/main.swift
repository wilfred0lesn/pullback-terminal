// Kør med apple/scripts/test.sh
import Foundation

let fixtures = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "apple/Tests/fixtures")
setvbuf(stdout, nil, _IOLBF, 0)
// En hængende test må aldrig blive hængende
DispatchQueue.global().asyncAfter(deadline: .now() + 60) { print("FEJL: testene tog over 60 s"); exit(2) }

await modelTests()
await formatTests()
await lotTests()
await prefillTests()
await verdictTests()
await apiTests()
await alertTests()
await webRuleTests()
await appModelTests()
await glanceTests()
await glanceSourceTests()
await deskTests()
await researchTests()
print("\(T.tests) tests, \(T.checks) kontroller, \(T.failures) fejl")
exit(T.failures == 0 ? 0 : 1)
