# Security Policy

## Supported Versions

Security fixes are maintained on the active `main` branch and the latest tagged release line:

| Version | Supported |
| :--- | :--- |
| `main` (active development) | Yes |
| Latest release tag | Yes |
| Older pre-release snapshots | No |

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

If you discover a security vulnerability in GodotTSX, please report it privately via **GitHub Security Advisories**:

1. Navigate to the repository's **Security** tab -> **Advisories** -> **Report a vulnerability** (`https://github.com/feelnorth/GodotTSX/security/advisories/new`).
2. Provide as much detail as possible:
   - Affected component (e.g., C++ `GDExtension` runtime, V8/JSC/JSVM binding bridge, AEAD `.jse`/`.pak` archive loader, Ed25519 signature verifier, `HotUpdate` client, CLI/build tooling, or Overseas WebGL2 CSP shell)
   - Reproduction steps or minimal proof-of-concept
   - Impact assessment and suggested remediation (if available)

---

## Scope & Response Process

We prioritize vulnerabilities affecting:
- Memory safety or arbitrary code execution in the C++20 `GDExtension` runtime (`native/godottsx_runtime/`, `ohos-host/`)
- Integrity or signature verification bypasses in `HotUpdate` SHA-256 / Ed25519 / ChaCha20-Poly1305 loaders
- Path traversal or command injection in `godottsx-cli` and platform packagers
- Strict CSP violations or XSS vectors in Web / H5 runtime templates

### What to Expect
- **Acknowledgment**: Within **5 business days** of your report.
- **Triage & Fix**: We will work with you to reproduce, validate, and develop a fix privately before public disclosure.
- **Credit**: Reporters who follow responsible disclosure will be credited in the security advisory and release notes unless anonymity is requested.
