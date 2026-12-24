// Forbind Phantom på iPhone. Appen beder kun om den offentlige adresse. Her findes ingen kode, der kan signere eller flytte penge.
// Phantom svarer krypteret (NaCl box: X25519, XSalsa20 og Poly1305). CryptoKit har kun X25519, så resten står her og
// holdes op mod TweetNaCl i testen.
import CryptoKit
import Foundation

/// Én forbindelse: en ny nøgle hver gang, kun i hukommelsen, brugt højst én gang.
struct PhantomLink: Sendable {
    static let scheme = "pullbackterminal"
    static let host = "phantom"
    enum Failure: Error, Equatable { case rejected, unreadable }

    private let key: Curve25519.KeyAgreement.PrivateKey
    init(key: Curve25519.KeyAgreement.PrivateKey = .init()) { self.key = key }

    static func isReply(_ url: URL) -> Bool { url.scheme?.lowercased() == scheme && url.host() == host }

    /// app_url og redirect_link skal have samme skema, ellers afviser Phantom
    var url: URL {
        var c = URLComponents(string: "https://phantom.com/ul/v1/connect")!
        c.queryItems = [
            .init(name: "app_url", value: "\(Self.scheme)://app"),
            .init(name: "dapp_encryption_public_key", value: Base58.encode(key.publicKey.rawRepresentation)),
            .init(name: "redirect_link", value: "\(Self.scheme)://\(Self.host)"),
            .init(name: "cluster", value: "mainnet-beta"),
        ]
        // Kolon og skråstreg er lovlige i en forespørgsel, men Phantom beder om fuld kodning
        c.percentEncodedQuery = c.percentEncodedQuery?.replacing(":", with: "%3A").replacing("/", with: "%2F")
        return c.url!
    }

    /// Adressen fra Phantoms svar. Sessionen, der følger med, bruges ikke og gemmes ikke.
    func address(from reply: URL) throws(Failure) -> String {
        var q: [String: String] = [:]
        for i in URLComponents(url: reply, resolvingAgainstBaseURL: false)?.queryItems ?? [] { q[i.name] = i.value }
        if q["errorCode"] != nil { throw .rejected }
        struct Body: Decodable { let public_key: String }
        guard let their = q["phantom_encryption_public_key"].flatMap(Base58.decode), let nonce = q["nonce"].flatMap(Base58.decode), let data = q["data"].flatMap(Base58.decode),
              let plain = open(data, nonce: nonce, from: their), let body = try? JSONDecoder().decode(Body.self, from: Data(plain)),
              case .address(let a) = SolAddress(body.public_key) else { throw .unreadable }
        return a
    }

    func open(_ box: [UInt8], nonce: [UInt8], from their: [UInt8]) -> [UInt8]? {
        guard nonce.count == 24, their.count == 32, let peer = try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: their),
              let secret = try? key.sharedSecretFromKeyAgreement(with: peer) else { return nil }
        return NaCl.open(box, nonce: nonce, key: NaCl.hsalsa(key: secret.withUnsafeBytes { Array($0) }, nonce: [UInt8](repeating: 0, count: 16)))
    }
}

enum Base58 {
    private static let alphabet = Array("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".utf8)

    static func encode(_ data: some Sequence<UInt8>) -> String {
        let bytes = Array(data)
        var digits: [Int] = []
        for b in bytes {
            var carry = Int(b)
            for i in digits.indices { carry += digits[i] << 8; digits[i] = carry % 58; carry /= 58 }
            while carry > 0 { digits.append(carry % 58); carry /= 58 }
        }
        return String(decoding: [UInt8](repeating: alphabet[0], count: bytes.prefix { $0 == 0 }.count) + digits.reversed().map { alphabet[$0] }, as: UTF8.self)
    }

    /// nil = ikke base58. Loftet holder et opdigtet svar fra at koste tid: regnearbejdet vokser med kvadratet.
    static func decode(_ s: String) -> [UInt8]? {
        guard !s.isEmpty, s.utf8.count <= 4096 else { return nil }
        var out: [UInt8] = []
        for ch in s.utf8 {
            guard var carry = alphabet.firstIndex(of: ch) else { return nil }
            for i in out.indices { carry += Int(out[i]) * 58; out[i] = UInt8(carry & 0xff); carry >>= 8 }
            while carry > 0 { out.append(UInt8(carry & 0xff)); carry >>= 8 }
        }
        return [UInt8](repeating: 0, count: s.utf8.prefix { $0 == alphabet[0] }.count) + out.reversed()
    }
}

/// Kun åbning af en secretbox. Bruges ikke til andet end Phantoms svar.
enum NaCl {
    private static func word(_ b: [UInt8], _ i: Int) -> UInt32 { UInt32(b[i]) | UInt32(b[i + 1]) << 8 | UInt32(b[i + 2]) << 16 | UInt32(b[i + 3]) << 24 }
    private static func bytes(_ w: UInt32) -> [UInt8] { [UInt8(truncatingIfNeeded: w), UInt8(truncatingIfNeeded: w >> 8), UInt8(truncatingIfNeeded: w >> 16), UInt8(truncatingIfNeeded: w >> 24)] }

    private static func state(_ key: [UInt8], _ input: [UInt8]) -> [UInt32] {
        let c: [UInt32] = [0x6170_7865, 0x3320_646e, 0x7962_2d32, 0x6b20_6574]
        let k = (0..<8).map { word(key, $0 * 4) }, n = (0..<4).map { word(input, $0 * 4) }
        return [c[0], k[0], k[1], k[2], k[3], c[1], n[0], n[1], n[2], n[3], c[2], k[4], k[5], k[6], k[7], c[3]]
    }

    private static func rounds(_ x: inout [UInt32]) {
        func quarter(_ a: Int, _ b: Int, _ c: Int, _ d: Int) {
            func rot(_ v: UInt32, _ n: UInt32) -> UInt32 { v << n | v >> (32 - n) }
            x[b] ^= rot(x[a] &+ x[d], 7); x[c] ^= rot(x[b] &+ x[a], 9); x[d] ^= rot(x[c] &+ x[b], 13); x[a] ^= rot(x[d] &+ x[c], 18)
        }
        for _ in 0..<10 {
            quarter(0, 4, 8, 12); quarter(5, 9, 13, 1); quarter(10, 14, 2, 6); quarter(15, 3, 7, 11)
            quarter(0, 1, 2, 3); quarter(5, 6, 7, 4); quarter(10, 11, 8, 9); quarter(15, 12, 13, 14)
        }
    }

    static func hsalsa(key: [UInt8], nonce: [UInt8]) -> [UInt8] {
        var x = state(key, nonce)
        rounds(&x)
        return [0, 5, 10, 15, 6, 7, 8, 9].flatMap { bytes(x[$0]) }
    }

    private static func stream(_ count: Int, key: [UInt8], nonce: [UInt8]) -> [UInt8] {
        let sub = hsalsa(key: key, nonce: Array(nonce[0..<16]))
        var out: [UInt8] = [], block: UInt32 = 0
        while out.count < count {
            let start = state(sub, Array(nonce[16..<24]) + bytes(block) + [0, 0, 0, 0])
            var x = start
            rounds(&x)
            for i in 0..<16 { out += bytes(x[i] &+ start[i]) }
            block += 1
        }
        return out
    }

    /// nil = beskeden er ændret, eller nøglen er en anden
    static func open(_ box: [UInt8], nonce: [UInt8], key: [UInt8]) -> [UInt8]? {
        guard box.count >= 16, nonce.count == 24, key.count == 32 else { return nil }
        let cipher = Array(box[16...]), pad = stream(32 + cipher.count, key: key, nonce: nonce)
        let tag = poly1305(cipher, key: Array(pad[0..<32]))
        guard zip(tag, box).reduce(UInt8(0), { $0 | ($1.0 ^ $1.1) }) == 0 else { return nil }
        return zip(cipher, pad[32...]).map { $0 ^ $1 }
    }

    /// Fem led à 26 bit, regnet modulo 2^130 − 5
    static func poly1305(_ m: [UInt8], key: [UInt8]) -> [UInt8] {
        let mask: UInt64 = 0x3ffffff
        func limbs(_ b: [UInt8], _ top: UInt64) -> [UInt64] {
            let t = (0..<4).map { UInt64(word(b, $0 * 4)) }
            return [t[0] & mask, (t[0] >> 26 | t[1] << 6) & mask, (t[1] >> 20 | t[2] << 12) & mask, (t[2] >> 14 | t[3] << 18) & mask, t[3] >> 8 | top << 24]
        }
        var clamped = Array(key[0..<16])
        for i in [3, 7, 11, 15] { clamped[i] &= 15 }
        for i in [4, 8, 12] { clamped[i] &= 252 }
        let r = limbs(clamped, 0)
        var h = [UInt64](repeating: 0, count: 5)
        for at in stride(from: 0, to: m.count, by: 16) {
            var b = Array(m[at..<min(at + 16, m.count)])
            let full = b.count == 16
            if !full { b.append(1); b += [UInt8](repeating: 0, count: 16 - b.count) }
            let n = limbs(b, full ? 1 : 0)
            for i in 0..<5 { h[i] += n[i] }
            var d = [UInt64](repeating: 0, count: 5)
            for i in 0..<5 { for j in 0..<5 { d[(i + j) % 5] += h[i] * r[j] * (i + j > 4 ? 5 : 1) } }
            var carry: UInt64 = 0
            for i in 0..<5 { d[i] += carry; h[i] = d[i] & mask; carry = d[i] >> 26 }
            h[0] += carry * 5
            h[1] += h[0] >> 26; h[0] &= mask
        }
        for _ in 0..<2 {
            var carry: UInt64 = 0
            for i in 0..<5 { h[i] += carry; carry = h[i] >> 26; h[i] &= mask }
            h[0] += carry * 5
        }
        // Er tallet mindst p = 2^130 − 5, trækkes p fra
        var g = h, carry: UInt64 = 5
        for i in 0..<5 { g[i] += carry; carry = g[i] >> 26; g[i] &= mask }
        if carry > 0 { h = g }
        let w = [h[0] | h[1] << 26, h[1] >> 6 | h[2] << 20, h[2] >> 12 | h[3] << 14, h[3] >> 18 | h[4] << 8].map { $0 & 0xffff_ffff }
        var out: [UInt8] = []
        carry = 0
        for i in 0..<4 { carry += w[i] + UInt64(word(key, 16 + i * 4)); out += bytes(UInt32(truncatingIfNeeded: carry)); carry >>= 32 }
        return out
    }
}
